import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createScopeService, issueKey, parseIssueUrl } from './scope.js';
import { initialIterationDates, startDay } from './dates.js';
import { createRateLimiter } from './rateLimit.js';
import { JSON_BODY_LIMIT_BYTES, WS_MAX_PAYLOAD_BYTES } from './limits.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Local secrets such as GITHUB_TOKEN. Real environment variables take precedence.
const ENV_FILE = path.resolve(__dirname, '..', '.env');
if (fs.existsSync(ENV_FILE) && typeof process.loadEnvFile === 'function') process.loadEnvFile(ENV_FILE);
const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'gantt.db');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS plans (
    slug       TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    state      TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

// --- Migrations: password protection columns (idempotent). ---
const planCols = new Set(db.prepare("PRAGMA table_info(plans)").all().map((c) => c.name));
if (!planCols.has('password_hash')) {
  db.exec('ALTER TABLE plans ADD COLUMN password_hash TEXT');
}
if (!planCols.has('password_version')) {
  db.exec('ALTER TABLE plans ADD COLUMN password_version INTEGER NOT NULL DEFAULT 0');
}
// A plan's permanent identity: unlike its slug it survives renames, and unlike its creation time it is
// never shared, so Delete plan… removes only the plan the user confirmed.
if (!planCols.has('uid')) {
  db.exec('ALTER TABLE plans ADD COLUMN uid TEXT');
}
{
  const setUid = db.prepare('UPDATE plans SET uid = ? WHERE slug = ?');
  for (const { slug } of db.prepare('SELECT slug FROM plans WHERE uid IS NULL').all()) setUid.run(crypto.randomUUID(), slug);
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS plans_uid ON plans (uid)');
// Unlock tokens are signed over the plan's uid. Plans that existed before that still accept the
// older slug-signed tokens until their password next changes, so open sessions stay unlocked; a plan
// created later (such as a replacement at a deleted plan's slug) never accepts one.
if (!planCols.has('legacy_tokens')) {
  db.exec('ALTER TABLE plans ADD COLUMN legacy_tokens INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE plans SET legacy_tokens = 1');
}

// --- GitHub scope tracking (enabled when GITHUB_TOKEN is set). ---
const scope = createScopeService({
  db,
  token: process.env.GITHUB_TOKEN,
  repos: (process.env.GITHUB_SCOPE_REPOS || '').split(','),
});

// --- Server secret for signing unlock tokens. ---
// Persisted in DATA_DIR so restarts don't invalidate all tokens.
const SECRET_FILE = path.join(DATA_DIR, '.token-secret');
let SERVER_SECRET;
if (process.env.PLAN_TOKEN_SECRET) {
  SERVER_SECRET = Buffer.from(process.env.PLAN_TOKEN_SECRET, 'utf8');
} else if (fs.existsSync(SECRET_FILE)) {
  SERVER_SECRET = fs.readFileSync(SECRET_FILE);
} else {
  SERVER_SECRET = crypto.randomBytes(32);
  fs.writeFileSync(SECRET_FILE, SERVER_SECRET, { mode: 0o600 });
}

const MAX_SLUG_LENGTH = 80;
// Top-level server routes; a plan at one of these slugs would shadow its project links.
const RESERVED_SLUGS = new Set(['api', 'ws']);

// Letters NFKD doesn't split into a base letter plus an accent, spelled out in ASCII.
const ASCII_SPELLINGS = { ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ħ: 'h', ŧ: 't' };
const slugify = (s) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ßæøœłđðþıħŧ]/g, c => ASCII_SPELLINGS[c])
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, '') || 'plan';

const slugTaken = db.prepare('SELECT 1 FROM plans WHERE slug = ?');
const uniqueSlug = (base) => {
  const taken = (slug) => RESERVED_SLUGS.has(slug) || slugTaken.get(slug);
  if (!taken(base)) return base;
  for (let i = 2; i < 10000; i++) {
    const suffix = `-${i}`;
    const cand = `${base.slice(0, MAX_SLUG_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!taken(cand)) return cand;
  }
  throw new Error('Could not allocate slug');
};

const selectPlan = db.prepare(
  'SELECT slug, name, state, uid, updated_at, password_hash, password_version, legacy_tokens FROM plans WHERE slug = ?',
);
const getPlan = (slug) => selectPlan.get(slug);
const selectRecentPlans = db.prepare('SELECT slug, name, updated_at FROM plans ORDER BY updated_at DESC LIMIT 100');
const listPlans = () => selectRecentPlans.all();
const MAX_LISTED_SLUGS = 100;
const plansBySlug = (slugs) =>
  slugs.length === 0
    ? []
    : db
        .prepare(`SELECT slug, name, updated_at FROM plans WHERE slug IN (${slugs.map(() => '?').join(',')})`)
        .all(...slugs);
const insertPlan = db.prepare(
  'INSERT INTO plans (slug, name, state, created_at, updated_at, uid) VALUES (?, ?, ?, ?, ?, ?)',
);
const planUidExists = db.prepare('SELECT 1 FROM plans WHERE uid = ?');
const updatePlan = db.prepare(
  // A null name (the update's title is missing or not a string) keeps the stored one;
  // a blank string is a cleared title and is saved as the blank name.
  'UPDATE plans SET state = ?, name = COALESCE(?, name), updated_at = ? WHERE slug = ?',
);
const updatePlanPassword = db.prepare(
  'UPDATE plans SET password_hash = ?, password_version = password_version + 1, legacy_tokens = 0, updated_at = ? WHERE slug = ?',
);
const deletePlan = db.prepare('DELETE FROM plans WHERE slug = ?');
const renamePlan = db.prepare('UPDATE plans SET slug = ?, legacy_tokens = 0, updated_at = ? WHERE slug = ?');

// --- Password hashing (scrypt; encoded as scrypt$<saltHex>$<hashHex>). ---
const SCRYPT_KEYLEN = 32;
const MAX_NAME_LENGTH = 200; // MAX_PLAN_NAME_LENGTH in src/planName.ts
// A trimmed plan name cut to MAX_NAME_LENGTH without splitting a surrogate pair (cutName in src/planName.ts).
const cutName = (text) => {
  const cut = text.trim().slice(0, MAX_NAME_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
};
const hashPassword = (plaintext) => {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(plaintext, salt, SCRYPT_KEYLEN);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
};
const verifyPassword = (plaintext, stored) => {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  let salt, expected;
  try {
    salt = Buffer.from(parts[1], 'hex');
    expected = Buffer.from(parts[2], 'hex');
  } catch {
    return false;
  }
  let actual;
  try {
    actual = crypto.scryptSync(plaintext, salt, expected.length);
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
};

// --- Unlock tokens (HMAC over uid:passwordVersion, no DB lookup needed). ---
// Signing the plan's permanent uid rather than its slug means a deleted plan's token never unlocks
// a new plan created at the same slug, and a rename keeps the token valid.
const tokenMac = (subject) => crypto.createHmac('sha256', SERVER_SECRET).update(subject).digest();
const issueToken = (row) => tokenMac(`${row.uid}:${row.password_version}`).toString('base64url');
const macMatches = (provided, subject) => {
  const expected = tokenMac(subject);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
};
const verifyToken = (row, token) => {
  if (!token || typeof token !== 'string') return false;
  let provided;
  try {
    provided = Buffer.from(token, 'base64url');
  } catch {
    return false;
  }
  if (macMatches(provided, `${row.uid}:${row.password_version}`)) return true;
  return Boolean(row.legacy_tokens) && macMatches(provided, `${row.slug}:${row.password_version}`);
};

const tokenFromReq = (req) => {
  const auth = req.headers && req.headers.authorization;
  if (auth && typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
};
const tokenFromUrl = (rawUrl) => {
  // Pulled out of req.url since the WS upgrade handler doesn't parse query strings.
  const qi = rawUrl.indexOf('?');
  if (qi === -1) return null;
  const params = new URLSearchParams(rawUrl.slice(qi + 1));
  return params.get('token');
};

// --- Crude per-slug+IP rate limit for /unlock to slow brute force. ---
const unlockLimiter = createRateLimiter({ windowMs: 60_000, max: 8 });
const checkRateLimit = (key) => unlockLimiter.check(key);
const clearRateLimit = (key) => unlockLimiter.clear(key);
const clearRateLimitPrefix = (prefix) => unlockLimiter.clearPrefix(prefix);

const uid = () => Math.random().toString(36).slice(2, 10);

const initialIterations = (today) =>
  initialIterationDates(startDay(today)).map((startDate) => ({ id: uid(), startDate }));

const initialPeople = () => [1, 2, 3].map((n) => ({ id: uid(), name: `Person ${n}` }));

const freshState = (title, today) => ({
  title,
  people: initialPeople(),
  projects: [],
  iterations: initialIterations(today),
  assignments: [],
});

/* ------------ HTTP ------------ */

const app = express();
app.use(express.json({ limit: JSON_BODY_LIMIT_BYTES }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/config', (_req, res) => res.json({ scope: { enabled: scope.enabled, repos: scope.repos } }));

// `?slugs=a,b` also returns those plans (e.g. this browser's visited ones) even when
// they fall outside the recent list, so the client can tell "old" from "deleted".
app.get('/api/plans', (req, res) => {
  const raw = typeof req.query.slugs === 'string' ? req.query.slugs : '';
  const slugs = [...new Set(raw.split(',').map(s => s.trim()).filter(Boolean))].slice(0, MAX_LISTED_SLUGS);
  const plans = listPlans();
  const listed = new Set(plans.map(p => p.slug));
  const extra = plansBySlug(slugs.filter(s => !listed.has(s)));
  res.json([...plans, ...extra]);
});

app.post('/api/plans', (req, res) => {
  const raw = req.body?.name;
  const name = typeof raw === 'string' ? cutName(raw) : '';
  if (!name) return res.status(400).json({ error: 'name required' });
  const base = slugify(name);
  const slug = uniqueSlug(base);
  // An optional starting state (e.g. next quarter's copy of a plan) replaces the fresh one.
  const given = req.body?.state;
  if (given !== undefined && !isStartingState(given)) return res.status(400).json({ error: 'invalid state' });
  const now = Date.now();
  const state = given === undefined ? freshState(name, req.body?.today) : { ...given, title: name };
  insertPlan.run(slug, name, JSON.stringify(state), now, now, crypto.randomUUID());
  res.json({ slug, name });
});

app.get('/api/plans/:slug', (req, res) => {
  const row = getPlan(req.params.slug);
  if (!row) return res.status(404).json({ error: 'not found' });
  const hasPassword = !!row.password_hash;
  if (hasPassword) {
    const token = tokenFromReq(req);
    if (!verifyToken(row, token)) {
      return res.status(401).json({ error: 'auth_required', requiresPassword: true, name: row.name, slug: row.slug });
    }
  }
  res.json({
    slug: row.slug,
    name: row.name,
    state: JSON.parse(row.state),
    updated_at: row.updated_at,
    id: row.uid,
    hasPassword,
  });
});

app.post('/api/plans/:slug/unlock', (req, res) => {
  const row = getPlan(req.params.slug);
  if (!row) return res.status(404).json({ error: 'not found' });
  if (!row.password_hash) return res.json({ token: issueToken(row), id: row.uid, hasPassword: false });

  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const rlKey = `unlock:${row.slug}:${ip}`;
  if (!checkRateLimit(rlKey)) {
    return res.status(429).json({ error: 'too_many_attempts', message: 'Too many attempts. Wait a minute and try again.' });
  }

  const password = String(req.body?.password ?? '');
  if (!password || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'wrong_password' });
  }
  clearRateLimit(rlKey);
  res.json({ token: issueToken(row), id: row.uid, hasPassword: true });
});

app.post('/api/plans/:slug/password', (req, res) => {
  const row = getPlan(req.params.slug);
  if (!row) return res.status(404).json({ error: 'not found' });
  const currentlyHasPw = !!row.password_hash;

  // Changing or removing requires either the old password OR a currently-valid token.
  if (currentlyHasPw) {
    const token = tokenFromReq(req);
    const currentPassword = req.body?.currentPassword;
    const hasValidToken = verifyToken(row, token);
    const hasCurrentPassword = typeof currentPassword === 'string' && currentPassword.length > 0;
    const hasValidPassword =
      hasCurrentPassword && verifyPassword(currentPassword, row.password_hash);
    if (hasCurrentPassword && !hasValidPassword) {
      return res.status(401).json({ error: 'auth_required' });
    }
    if (!hasValidToken && !hasValidPassword) {
      return res.status(401).json({ error: 'auth_required' });
    }
  }

  const raw = req.body?.newPassword;
  const removing = raw === null;
  const newPassword = typeof raw === 'string' ? raw : '';
  if (!removing) {
    if (newPassword.length < 4) {
      return res.status(400).json({ error: 'password_too_short', message: 'Password must be at least 4 characters.' });
    }
    if (newPassword.length > 256) {
      return res.status(400).json({ error: 'password_too_long', message: 'Password must be at most 256 characters.' });
    }
  }

  const nextHash = removing ? null : hashPassword(newPassword);
  updatePlanPassword.run(nextHash, Date.now(), row.slug);

  const after = getPlan(row.slug);
  if (!after) return res.status(500).json({ error: 'lost_row' });
  // Open sockets were let in with tokens this change just invalidated.
  if (!removing) closeForPassword(row.slug);
  if (removing) {
    return res.json({ token: null, hasPassword: false });
  }
  res.json({ token: issueToken(after), hasPassword: true });
});

app.post('/api/plans/:slug/rename', (req, res) => {
  const row = getPlan(req.params.slug);
  if (!row) return res.status(404).json({ error: 'not found' });

  if (row.password_hash && !verifyToken(row, tokenFromReq(req))) {
    return res.status(401).json({ error: 'auth_required' });
  }

  const newSlug = req.body?.slug;
  if (typeof newSlug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(newSlug) || newSlug.length > MAX_SLUG_LENGTH) {
    return res.status(400).json({ error: 'invalid_slug' });
  }
  if (newSlug !== row.slug && (RESERVED_SLUGS.has(newSlug) || getPlan(newSlug))) {
    return res.status(409).json({ error: 'slug_exists' });
  }

  try {
    renamePlan.run(newSlug, Date.now(), row.slug);
  } catch (error) {
    if (error?.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'slug_exists' });
    }
    throw error;
  }

  if (newSlug !== row.slug) {
    // Open tabs follow the new slug from the close reason (see renamedSlugFromClose in src/usePlan.ts).
    closeRoom(row.slug, `plan_renamed:${newSlug}`, newSlug);
    clearRateLimitPrefix(`unlock:${row.slug}:`);
  }
  res.json({
    slug: newSlug,
    token: issueToken(row),
  });
});

app.delete('/api/plans/:slug', (req, res) => {
  const row = getPlan(req.params.slug);
  // `id` names the plan the client confirmed; a slug renamed away or taken by another plan since then
  // isn't that plan, so nothing is deleted. When that plan is gone everywhere it was already deleted (a
  // retry after a lost reply), which is success; when it lives on at another slug, it was renamed.
  const expected = req.query.id;
  if (expected !== undefined && (!row || row.uid !== String(expected))) {
    return planUidExists.get(String(expected)) ? res.status(409).json({ error: 'plan_changed' }) : res.json({ ok: true });
  }
  if (!row) return res.json({ ok: true });
  if (row.password_hash) {
    const token = tokenFromReq(req);
    if (!verifyToken(row, token)) {
      return res.status(401).json({ error: 'auth_required' });
    }
  }
  deletePlan.run(req.params.slug);
  closeRoom(row.slug);
  clearRateLimitPrefix(`unlock:${row.slug}:`);
  res.json({ ok: true });
});

/* ------------ GitHub scope tracking ------------ */

/** The plan row if the request may read it; otherwise responds with an error. */
const readablePlan = (req, res) => {
  const row = getPlan(req.params.slug);
  if (!row) {
    res.status(404).json({ error: 'not found' });
    return null;
  }
  if (row.password_hash && !verifyToken(row, tokenFromReq(req))) {
    res.status(401).json({ error: 'auth_required' });
    return null;
  }
  return row;
};

/** The issue in `?url=` if this plan links to it; otherwise responds with an error.
 *  Only linked issues are served, so the server's token can't read arbitrary issues. */
const scopeIssue = (req, res) => {
  if (!scope.enabled) {
    res.status(503).json({ error: 'not_configured' });
    return null;
  }
  const row = readablePlan(req, res);
  if (!row) return null;
  const ref = parseIssueUrl(req.query.url);
  if (!ref) {
    res.status(400).json({ error: 'bad_url' });
    return null;
  }
  let projects = [];
  try {
    projects = JSON.parse(row.state).projects ?? [];
  } catch {}
  const key = issueKey(ref);
  const linked = projects.some((p) => {
    const linkedRef = parseIssueUrl(p?.url);
    return linkedRef && issueKey(linkedRef) === key;
  });
  if (!linked || !scope.allows(ref)) {
    res.status(403).json({ error: 'not_linked' });
    return null;
  }
  return ref;
};

app.get('/api/plans/:slug/scope', async (req, res) => {
  const ref = scopeIssue(req, res);
  if (ref) res.json(await scope.get(ref));
});

app.post('/api/plans/:slug/scope/refresh', async (req, res) => {
  const ref = scopeIssue(req, res);
  if (ref) res.json(await scope.refresh(ref));
});

/* ------------ Static frontend (production) ------------ */

const isApiPath = (p) => /^\/api(\/|$)/i.test(p);

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { index: false, maxAge: '1h' }));
  // SPA fallback: any non-API GET serves index.html
  app.get(/^(?!\/(api|ws)(\/|$)).*/i, (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.use((req, res, next) => {
  if (isApiPath(req.path)) return res.status(404).json({ error: 'not found' });
  next();
});

// API errors answer JSON like every other API response, never Express's HTML page or a stack trace.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
  if (!isApiPath(req.path)) return next(err);
  const status = err?.status ?? err?.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return res.status(status).json({ error: status === 404 ? 'not found' : 'bad_request' });
  }
  console.error('[gantt] API error', req.method, req.path, err);
  res.status(500).json({ error: 'server_error' });
});

/* ------------ WebSocket ------------ */

const server = createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });

// Heartbeat: a connection that died without a TCP close (lid closed, Wi-Fi dropped) would
// otherwise stay in its room for hours and keep counting toward `peers`. Each interval,
// sockets that didn't answer the previous ping are terminated (firing 'close', which leaves
// the room and broadcasts the new count) and the rest are pinged. Browsers answer pings
// automatically. WS_HEARTBEAT_MS overrides the interval (tests lower it).
const WS_HEARTBEAT_MS = Number(process.env.WS_HEARTBEAT_MS) > 0 ? Number(process.env.WS_HEARTBEAT_MS) : 30_000;
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws._alive) {
      ws.terminate();
      continue;
    }
    ws._alive = false;
    ws.ping();
  }
}, WS_HEARTBEAT_MS);
server.on('close', () => clearInterval(heartbeat));

/** Map<slug, Set<WebSocket>> */
const rooms = new Map();

const join = (slug, ws) => {
  let set = rooms.get(slug);
  if (!set) rooms.set(slug, (set = new Set()));
  set.add(ws);
  return set;
};
const leave = (slug, ws) => {
  const set = rooms.get(slug);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) rooms.delete(slug);
};
const broadcast = (slug, fromWs, payload) => {
  const set = rooms.get(slug);
  if (!set) return;
  const data = JSON.stringify(payload);
  for (const ws of set) {
    if (ws !== fromWs && ws.readyState === ws.OPEN) ws.send(data);
  }
};

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
const hasStrings = (value, keys) => isRecord(value) && keys.every(key => typeof value[key] === 'string');

const optionalStrings = (value, keys) => keys.every(key => value[key] === undefined || typeof value[key] === 'string');
const isQuarter = q =>
  isRecord(q) &&
  ['engineers', 'weeksInQuarter', 'firstResponderWeeks', 'weeksPerEM'].every(key => Number.isFinite(q[key])) &&
  Array.isArray(q.buffers) &&
  q.buffers.every(b => hasStrings(b, ['id', 'label']) && Number.isFinite(b.pct));
// A real calendar day as `YYYY-MM-DD`; the planner's date math throws on anything else.
const isISODay = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  // setUTCFullYear, unlike Date.UTC, doesn't map years 0–99 to 1900–1999.
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const isRecordValue = value => !!value && typeof value === 'object' && !Array.isArray(value);
const weekIteration = weekId => weekId.slice(0, weekId.lastIndexOf(':'));
// Tabs loaded before start dates were checked can still hold a string one the planner now drops
// (`src/migrate.ts`). Drop those iterations, and the assignments and week notes of any id
// with no surviving iteration, so the tab's other edits are still saved. Returns the same
// object when nothing is dropped.
function withoutMalformedIterations(state) {
  if (!isRecordValue(state) || !Array.isArray(state.iterations)) return state;
  const malformed = i => isRecordValue(i) && typeof i.startDate === 'string' && !isISODay(i.startDate);
  const iterations = state.iterations.filter(i => !malformed(i));
  if (iterations.length === state.iterations.length) return state;
  const kept = new Set(iterations.filter(isRecordValue).map(i => i.id));
  const dropped = new Set(state.iterations
    .filter(i => malformed(i) && !kept.has(i.id))
    .map(i => i.id));
  const out = { ...state, iterations };
  if (Array.isArray(state.assignments)) {
    out.assignments = state.assignments.filter(a =>
      !isRecordValue(a) || typeof a.weekId !== 'string' || !dropped.has(weekIteration(a.weekId)));
  }
  if (isRecordValue(state.weekNotes)) {
    out.weekNotes = Object.fromEntries(Object.entries(state.weekNotes).filter(([k]) => !dropped.has(weekIteration(k))));
  }
  return out;
}
const isWeekNotes = notes => isRecord(notes) && Object.values(notes).every(n => typeof n === 'string');

// Light shape check for client updates: a malformed state would replace the whole plan, and
// the planner crashes on list entries without the string fields it reads on load (ids, names,
// project colors, iteration start dates, which must be real `YYYY-MM-DD` days), non-string week notes or a quarter without buffers.
// Other optional fields stay unchecked.
const isPlanState = state =>
  isRecord(state) &&
  ['people', 'projects', 'iterations', 'assignments'].every(key => Array.isArray(state[key])) &&
  state.people.every(p => hasStrings(p, ['id', 'name'])) &&
  state.projects.every(p => hasStrings(p, ['id', 'name', 'color'])) &&
  state.iterations.every(i => hasStrings(i, ['id']) && isISODay(i.startDate)) &&
  state.assignments.every(a => hasStrings(a, ['id', 'personId', 'weekId', 'projectId'])) &&
  (state.weekNotes === undefined || isWeekNotes(state.weekNotes)) &&
  (state.quarter === undefined || isQuarter(state.quarter));

// A supplied starting state is stored as-is, so check every entry the planner reads.
const isStartingState = state =>
  isPlanState(state) &&
  state.projects.every(p =>
    optionalStrings(p, ['releaseDate', 'url', 'notes']) &&
    (p.driId === null || p.driId === undefined || typeof p.driId === 'string') &&
    (p.milestones === undefined || (Array.isArray(p.milestones) && p.milestones.every(m => hasStrings(m, ['id', 'name']) && optionalStrings(m, ['releaseDate', 'url'])))));

// Custom close code for a deleted or renamed plan. Renames send `plan_renamed:<newSlug>` so open tabs follow.
const PLAN_MISSING_CLOSE = 4404;
// Sockets sent a close but not yet closed. They're out of `rooms`, but a later rename or
// delete of the plan they now point at must still retarget them.
const closingSockets = new Set();
function closeRoom(slug, reason = 'plan_deleted', renamedTo = null) {
  const set = rooms.get(slug) ?? new Set();
  rooms.delete(slug);
  for (const ws of closingSockets) {
    // A null slug means the plan is gone, so a late update can't land on a reused name.
    if (ws._slug === slug) ws._slug = renamedTo;
  }
  for (const ws of set) {
    // An update the tab sent before it saw this close still reaches the renamed plan.
    ws._slug = renamedTo;
    closingSockets.add(ws);
    ws.close(PLAN_MISSING_CLOSE, reason);
  }
}

// Custom close code for sockets whose token a password change invalidated; tabs re-check access.
const PASSWORD_CHANGED_CLOSE = 4401;
function closeForPassword(slug) {
  // Sockets still closing after a rename save to the plan they now point at; revoke those too.
  for (const ws of closingSockets) {
    if (ws._slug === slug) ws._revoked = true;
  }
  const set = rooms.get(slug);
  if (!set) return;
  rooms.delete(slug);
  for (const ws of set) {
    // An update the tab sent before it saw this close must not be saved.
    ws._revoked = true;
    ws.close(PASSWORD_CHANGED_CLOSE, 'password_changed');
  }
}

server.on('upgrade', (req, socket, head) => {
  const m = req.url && req.url.match(/^\/ws\/([^/?#]+)/);
  if (!m) {
    socket.destroy();
    return;
  }
  let slug;
  try {
    slug = decodeURIComponent(m[1]);
  } catch {
    socket.destroy();
    return;
  }
  const row = getPlan(slug);
  if (!row) {
    socket.destroy();
    return;
  }
  if (row.password_hash) {
    const token = tokenFromUrl(req.url);
    if (!verifyToken(row, token)) {
      // Custom 4401 close so the client can distinguish auth failure from network errors.
      socket.write(
        'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      );
      socket.destroy();
      return;
    }
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws._slug = slug;
    ws._alive = true;
    ws.on('pong', () => { ws._alive = true; });
    join(slug, ws);
    // Send hello with current state + presence count
    const set = rooms.get(slug);
    ws.send(JSON.stringify({ type: 'hello', state: JSON.parse(row.state), name: row.name, id: row.uid, peers: set.size }));
    // Notify others of new presence
    broadcast(slug, ws, { type: 'peers', peers: set.size });

    ws.on('message', (raw) => {
      let msg;
      if (ws._revoked) return;
      const size = Array.isArray(raw)
        ? raw.reduce((n, b) => n + b.length, 0)
        : raw.byteLength;
      // An oversized message is treated as a rejected update rather than closing the socket:
      // the client would keep it, reconnect and resend it forever.
      const tooLarge = size > JSON_BODY_LIMIT_BYTES;
      if (!tooLarge) {
        try { msg = JSON.parse(String(raw)); } catch { return; }
        if (!isRecord(msg) || msg.type !== 'update') return;
      }
      const state = tooLarge ? null : withoutMalformedIterations(msg.state);
      const target = ws._slug;
      // Every update gets one ack, in order with the broadcasts: a `state` the sender receives
      // before the ack was saved before its update, which replaced it, so the sender ignores
      // it (see unackedRef in src/usePlan.ts). The ack carries the saved state when it differs
      // from what the sender sent.
      if (tooLarge || !isPlanState(state)) {
        const row = target ? getPlan(target) : null;
        if (!row) {
          ws.close(PLAN_MISSING_CLOSE, 'plan_deleted');
          return;
        }
        ws.send(JSON.stringify({ type: 'ack', state: JSON.parse(row.state) }));
        return;
      }
      const title = state.title;
      const name = typeof title === 'string' ? cutName(title) : null;
      const { changes } = target
        ? updatePlan.run(JSON.stringify(state), name, Date.now(), target)
        : { changes: 0 };
      if (changes === 0) {
        ws.close(PLAN_MISSING_CLOSE, 'plan_deleted');
        return;
      }
      broadcast(target, ws, { type: 'state', state });
      ws.send(JSON.stringify(state === msg.state ? { type: 'ack' } : { type: 'ack', state }));
    });

    // ws closes the socket itself (e.g. 1009 for a message over WS_MAX_PAYLOAD_BYTES);
    // without a listener the 'error' event would crash the server.
    ws.on('error', () => {});

    ws.on('close', () => {
      closingSockets.delete(ws);
      leave(slug, ws);
      const peers = rooms.get(slug)?.size ?? 0;
      broadcast(slug, ws, { type: 'peers', peers });
    });
  });
});

const PORT = Number(process.env.PORT || 8787);
server.listen(PORT, () => {
  console.log(`[gantt] server listening on http://localhost:${PORT}`);
});

