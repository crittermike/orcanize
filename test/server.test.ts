import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { WebSocket as WsClient } from 'ws';
import { JSON_BODY_LIMIT_BYTES, WS_MAX_PAYLOAD_BYTES } from '../server/limits.js';
import { previewSlug } from '../src/slugPreview.ts';

const SERVER = path.resolve(import.meta.dirname, '..', 'server', 'index.js');
const dataDir = mkdtempSync(path.join(tmpdir(), 'planner-test-'));
let port = 0;
let proc: ChildProcess | null = null;
const base = (at = port) => `http://127.0.0.1:${at}`;

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer().listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    }).on('error', reject);
  });

const launch = async (at: number, dir: string, env: Record<string, string> = {}) => {
  // Empty GITHUB_TOKEN stops a local .env from enabling GitHub calls.
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(at), DATA_DIR: dir, GITHUB_TOKEN: '', GITHUB_SCOPE_REPOS: '', PLAN_TOKEN_SECRET: '', ...env },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base(at)}/api/health`)).ok) return child;
    } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  child.kill();
  throw new Error('server did not start');
};

const start = async () => {
  proc = await launch(port, dataDir);
};

const kill = (child: ChildProcess | null) =>
  new Promise<void>(resolve => {
    if (!child || child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill();
  });

const stop = () => kill(proc);

test('closes malformed WebSocket paths without stopping the server', async () => {
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('malformed WebSocket upgrade was not closed'));
    }, 2000);
    socket.once('connect', () => {
      socket.write([
        'GET /ws/%E0%A4%A HTTP/1.1',
        `Host: 127.0.0.1:${port}`,
        'Connection: Upgrade',
        'Upgrade: websocket',
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        '',
        '',
      ].join('\r\n'));
    });
    socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
  });

  assert.equal((await api('GET', '/api/health')).status, 200);
});

const api = async (method: string, url: string, body?: unknown, token?: string, at = port) => {
  const res = await fetch(base(at) + url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

const createPlan = async (name: string) => (await api('POST', '/api/plans', { name })).body.slug as string;

/** Opens a socket and resolves with it once the server's hello arrives. */
const connect = (slug: string, token?: string, at = port) =>
  new Promise<{ ws: WebSocket; hello: any; next: () => Promise<any> }>((resolve, reject) => {
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const ws = new WebSocket(`ws://127.0.0.1:${at}/ws/${slug}${qs}`);
    const queue: any[] = [];
    const waiters: ((m: any) => void)[] = [];
    ws.onmessage = e => {
      const msg = JSON.parse(String(e.data));
      const w = waiters.shift();
      if (w) w(msg);
      else queue.push(msg);
    };
    const next = () =>
      queue.length
        ? Promise.resolve(queue.shift())
        : new Promise((r, fail) => {
            waiters.push(r);
            setTimeout(() => fail(new Error('no message within 2s')), 2000).unref();
          });
    ws.onerror = () => reject(new Error('socket error'));
    next().then(hello => resolve({ ws, hello, next }), reject);
  });

before(async () => {
  port = await freePort();
  await start();
});

after(async () => {
  await stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test('lists requested plans outside the 100 most recently updated', async () => {
  const oldest = await createPlan('Long Ago Plan');
  await new Promise(r => setTimeout(r, 5));
  for (let i = 0; i < 100; i++) await createPlan(`Filler ${i}`);

  const recent = (await api('GET', '/api/plans')).body as { slug: string }[];
  assert.equal(recent.length, 100);
  assert.ok(!recent.some(p => p.slug === oldest));

  const qs = encodeURIComponent([oldest, 'never-existed', oldest, recent[0].slug].join(','));
  const list = (await api('GET', `/api/plans?slugs=${qs}`)).body as { slug: string; name: string }[];
  assert.equal(list.length, 101);
  assert.equal(list.filter(p => p.slug === oldest).length, 1);
  assert.equal(list.find(p => p.slug === oldest)?.name, 'Long Ago Plan');
  assert.ok(!list.some(p => p.slug === 'never-existed'));
});

test('creates plans with unique slugs and serves them', async () => {
  const slug = await createPlan('Team Plan');
  assert.equal(slug, 'team-plan');
  assert.equal(await createPlan('Team Plan'), 'team-plan-2');
  assert.equal(await createPlan('Øresund launch'), 'oresund-launch');

  const { status, body } = await api('GET', `/api/plans/${slug}`);
  assert.equal(status, 200);
  assert.equal(body.state.title, 'Team Plan');
  assert.equal(body.state.people.length, 3);
  assert.equal(body.state.iterations.length, 3);
  assert.equal(body.hasPassword, false);

  const list = (await api('GET', '/api/plans')).body as { slug: string }[];
  assert.ok(list.some(p => p.slug === slug));

  assert.equal((await api('POST', '/api/plans', { name: '  ' })).status, 400);
  assert.equal((await api('GET', '/api/plans/missing')).status, 404);
});

test('never gives a plan the reserved slugs api or ws', async () => {
  const apiSlug = await createPlan('API');
  const wsSlug = await createPlan('WS');
  assert.equal(apiSlug, 'api-2');
  assert.equal(wsSlug, 'ws-2');

  for (const slug of ['api', 'ws']) {
    const renamed = await api('POST', `/api/plans/${wsSlug}/rename`, { slug });
    assert.equal(renamed.status, 409);
    assert.equal(renamed.body.error, 'slug_exists');
  }
  assert.equal((await api('GET', `/api/plans/${wsSlug}`)).status, 200);
});

test("a new plan's first iteration starts on the Monday of the creator's date", async () => {
  const day = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const mondayOf = (iso: string) => {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
  const firstStart = async (today: unknown) => {
    const { body } = await api('POST', '/api/plans', { name: 'Week start', today });
    return (await api('GET', `/api/plans/${body.slug}`)).body.state.iterations[0].startDate as string;
  };
  for (const offset of [-2, -1, 1, 2]) assert.equal(await firstStart(day(offset)), mondayOf(day(offset)));
  // Missing, malformed or distant dates fall back to the server's own day.
  for (const bad of [undefined, 'soon', '2026-02-30', day(30)]) assert.equal(await firstStart(bad), mondayOf(day(0)));
});

test('creates a plan from a given starting state and rejects a malformed one', async () => {
  const state = {
    title: 'ignored',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', driId: 'p1' }],
    iterations: [{ id: 'i1', startDate: '2026-09-28' }],
    assignments: [],
    quarter: { engineers: 4, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [] },
  };
  const { status, body: created } = await api('POST', '/api/plans', { name: '  Next Quarter  ', state });
  assert.equal(status, 200);
  const { body } = await api('GET', `/api/plans/${created.slug}`);
  assert.equal(body.hasPassword, false);
  assert.deepEqual(body.state, { ...state, title: 'Next Quarter' });

  for (const bad of [
    null,
    [],
    'x',
    { ...state, assignments: undefined },
    { ...state, projects: [null] },
    { ...state, people: [{ id: 'p1' }] },
    { ...state, iterations: [{ id: 'i1' }] },
    { ...state, iterations: [{ id: 'i1', startDate: 'soon' }] },
    { ...state, iterations: [{ id: 'i1', startDate: '2026-13-45' }] },
    { ...state, assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0' }] },
    { ...state, quarter: { ...state.quarter, buffers: [null] } },
    { ...state, projects: [{ id: 'x', name: 'X', color: 'blue', releaseDate: 20270101 }] },
    { ...state, projects: [{ id: 'x', name: 'X', color: 'blue', milestones: [{ id: 'm', name: 'M', releaseDate: 1 }] }] },
    { ...state, weekNotes: { 'i1:0': {} } },
  ]) {
    assert.equal((await api('POST', '/api/plans', { name: 'Bad', state: bad })).status, 400);
  }
});

test('a duplicated plan keeps its assignments, week notes and project fields', async () => {
  const state = {
    title: 'Q3 (copy)',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{
      id: 'x', name: 'Exports', color: 'blue', driId: 'p1', estimateEM: 3, priority: 1, descoped: true,
      url: 'https://example.com', notes: 'n', releaseDate: '2026-09-30',
      milestones: [{ id: 'm1', name: 'M1', releaseDate: '2026-08-15', github: true }],
    }],
    iterations: [{ id: 'i1', startDate: '2026-09-28', goal: 'Ship' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' }],
    weekNotes: { 'i1:0': 'Keep me' },
    quarter: { engineers: 4, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [{ id: 'b', label: 'Bugs', pct: 10 }] },
  };
  const { status, body: created } = await api('POST', '/api/plans', { name: state.title, state });
  assert.equal(status, 200);
  assert.deepEqual((await api('GET', `/api/plans/${created.slug}`)).body.state, state);
});

test('rejects non-string plan names and answers malformed JSON with a JSON error', async () => {
  const before = (await api('GET', '/api/plans')).body;
  for (const name of [{ a: 1 }, 42, ['x'], true]) {
    const { status, body } = await api('POST', '/api/plans', { name });
    assert.equal(status, 400);
    assert.equal(body.error, 'name required');
  }
  // The list is capped at 100, newest first, so a created plan would change its entries, not always its length.
  assert.deepEqual((await api('GET', '/api/plans')).body, before);

  const res = await fetch(`${base()}/api/plans`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{bad',
  });
  assert.equal(res.status, 400);
  assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal((await res.json()).error, 'invalid_json');

  const big = await fetch(`${base()}/api/plans`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Big', pad: 'x'.repeat(JSON_BODY_LIMIT_BYTES) }),
  });
  assert.equal(big.status, 413);
  assert.equal((await big.json()).error, 'too_large');
});

test('answers JSON, never HTML or a stack, for bad URL encoding and unknown API routes', async () => {
  const bad = await fetch(`${base()}/api/plans/%E0%A4%A`);
  assert.equal(bad.status, 400);
  assert.match(bad.headers.get('content-type') ?? '', /^application\/json/);
  const badText = await bad.text();
  assert.deepEqual(JSON.parse(badText), { error: 'bad_request' });
  assert.doesNotMatch(badText, /URIError|server[\\/]/);

  const missing = await fetch(`${base()}/api/nope`);
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('content-type') ?? '', /^application\/json/);
  assert.deepEqual(await missing.json(), { error: 'not found' });

  const upper = await fetch(`${base()}/API/plans/%E0%A4%A`);
  assert.equal(upper.status, 400);
  assert.deepEqual(await upper.json(), { error: 'bad_request' });

  for (const p of ['/api', '/API', '/Api/nope']) {
    const res = await fetch(`${base()}${p}`);
    assert.equal(res.status, 404, p);
    assert.deepEqual(await res.json(), { error: 'not found' }, p);
  }
});

test('answers a bare JSON 500, never HTML or a stack, when an API route throws', async () => {
  const slug = await createPlan('Corrupt plan');
  const db = new Database(path.join(dataDir, 'gantt.db'));
  try {
    db.prepare('UPDATE plans SET state = ? WHERE slug = ?').run('{not json', slug);
  } finally {
    db.close();
  }
  const res = await fetch(`${base()}/api/plans/${slug}`);
  assert.equal(res.status, 500);
  assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
  const text = await res.text();
  assert.deepEqual(JSON.parse(text), { error: 'server_error' });
  assert.doesNotMatch(text, /SyntaxError|server[\\/]/);
});

test('folds accents in plan slugs', async () => {
  const { body } = await api('POST', '/api/plans', { name: 'Café Roadmap' });
  assert.match(body.slug, /^cafe-roadmap(?:-\d+)?$/);
});

test('keeps styled capital letters in plan slugs', async () => {
  assert.match(await createPlan('𝐐𝟒 𝐑𝐨𝐚𝐝𝐦𝐚𝐩'), /^q4-roadmap(?:-\d+)?$/);
  assert.match(await createPlan('ℌello team'), /^hello-team(?:-\d+)?$/);
});

test('spells out Turkish ı, Maltese ħ and Sámi ŧ in plan slugs', async () => {
  assert.match(await createPlan('Kırmızı Takım'), /^kirmizi-takim(?:-\d+)?$/);
  assert.match(await createPlan('Ħamrun'), /^hamrun(?:-\d+)?$/);
  assert.match(await createPlan('Ŧest'), /^test(?:-\d+)?$/);
});

test('cuts plan slugs at 80 characters without a trailing hyphen', async () => {
  const { body } = await api('POST', '/api/plans', { name: 'a'.repeat(79) + ' b' });
  assert.equal(body.slug, 'a'.repeat(79));
});

test('keeps suffixed slugs for long duplicate names within 80 characters', async () => {
  const name = 'x'.repeat(77) + ' ' + 'y'.repeat(30);
  const slugs = [await createPlan(name), await createPlan(name), await createPlan(name)];
  assert.equal(new Set(slugs).size, 3);
  for (const slug of slugs) {
    assert.ok(slug.length <= 80, slug);
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  }
  assert.equal(slugs[0], 'x'.repeat(77) + '-yy');
  assert.equal(slugs[1], 'x'.repeat(77) + '-2');
});

test('gives new plans the slug the Home URL preview shows', async () => {
  const db = new Database(path.join(dataDir, 'gantt.db'), { readonly: true });
  const slugs = db.prepare('SELECT slug FROM plans');
  try {
    const names = [
      'Café Roadmap', 'Øresund launch', 'Straße ŒUVRE Łódź', 'İstanbul ıħŧ', 'Đorđe þing ðæ', '𝐐𝟒 𝐑𝐨𝐚𝐝𝐦𝐚𝐩',
      '🚀🚀🚀', '  --Q4!!  ', 'API', 'ws', 'slug parity '.repeat(6) + 'ending past eighty',
      'z'.repeat(78) + ' tail',
    ];
    // Each name twice, so the second one exercises the "-2", "-3", … suffixes too.
    for (const name of [...names, ...names]) {
      const taken = new Set(slugs.pluck().all() as string[]);
      const expected = previewSlug(name, taken);
      const { status, body } = await api('POST', '/api/plans', { name });
      assert.equal(status, 200, name);
      assert.equal(body.slug, expected, `server and preview disagree for ${JSON.stringify(name)}`);
    }
  } finally {
    db.close();
  }
});

test('caps plan names at 200 characters on create', async () => {
  const { body: created } = await api('POST', '/api/plans', { name: 'n'.repeat(1000) });
  assert.equal(created.name.length, 200);
  const { body } = await api('GET', `/api/plans/${created.slug}`);
  assert.equal(body.name, created.name);
  assert.equal(body.state.title, created.name);
});

test('caps plan names without cutting an emoji in half', async () => {
  const { body: created } = await api('POST', '/api/plans', { name: 'a'.repeat(199) + '😀' });
  assert.equal(created.name, 'a'.repeat(199));
  const { body } = await api('GET', `/api/plans/${created.slug}`);
  assert.equal(body.name, 'a'.repeat(199));
});

test('syncs updates between clients and saves them', async () => {
  const slug = await createPlan('Sync');
  const a = await connect(slug);
  const b = await connect(slug);
  assert.equal(a.hello.state.title, 'Sync');
  assert.equal((await a.next()).peers, 2);

  const state = { ...b.hello.state, title: 'Renamed', assignments: [{ id: 'x', personId: 'p', weekId: 'w:0', projectId: '__pto__' }] };
  b.ws.send(JSON.stringify({ type: 'update', state }));
  const msg = await a.next();
  assert.equal(msg.type, 'state');
  assert.deepEqual(msg.state, state);
  assert.deepEqual(await b.next(), { type: 'ack' });

  const saved = (await api('GET', `/api/plans/${slug}`)).body;
  assert.deepEqual(saved.state, state);
  assert.equal(saved.name, 'Renamed');
  a.ws.close();
  b.ws.close();
});

test('rejects a WebSocket update over the body limit with an ack, keeping the socket open', { timeout: 20000 }, async () => {
  const slug = await createPlan('Payload');
  const a = await connect(slug);
  const update = (state: unknown) => JSON.stringify({ type: 'update', state });
  const padded = (bytes: number) => {
    const base = { ...a.hello.state, projects: [{ id: 'big', name: 'Big', color: '#000', notes: '' }] };
    const pad = bytes - Buffer.byteLength(update(base));
    return { ...base, projects: [{ ...base.projects[0], notes: 'x'.repeat(pad) }] };
  };
  const saved = async () => (await api('GET', `/api/plans/${slug}`)).body.state;

  const fits = padded(JSON_BODY_LIMIT_BYTES);
  assert.equal(Buffer.byteLength(update(fits)), JSON_BODY_LIMIT_BYTES);
  a.ws.send(update(fits));
  assert.deepEqual(await a.next(), { type: 'ack' });
  assert.deepEqual(await saved(), fits);

  let closedCode: number | null = null;
  a.ws.addEventListener('close', e => { closedCode = e.code; });
  a.ws.send(update(padded(JSON_BODY_LIMIT_BYTES + 1)));
  assert.deepEqual(await a.next(), { type: 'ack', state: fits });
  assert.equal(closedCode, null);
  assert.equal(a.ws.readyState, WebSocket.OPEN);
  assert.deepEqual(await saved(), fits);

  const next = { ...a.hello.state, title: 'After' };
  a.ws.send(update(next));
  assert.deepEqual(await a.next(), { type: 'ack' });
  assert.deepEqual(await saved(), next);

  const closed = new Promise<number>(resolve => a.ws.addEventListener('close', e => resolve(e.code)));
  a.ws.send(update(padded(WS_MAX_PAYLOAD_BYTES + 1)));
  assert.equal(await closed, 1009);
  assert.deepEqual(await saved(), next);
});

test('derives the plan name from WebSocket titles like plan creation does', async () => {
  const slug = await createPlan('Original');
  const a = await connect(slug);
  const b = await connect(slug);
  assert.equal((await a.next()).peers, 2);
  const listedName = async () =>
    ((await api('GET', '/api/plans')).body as { slug: string; name: string }[]).find(p => p.slug === slug)?.name;

  const steps: [unknown, string][] = [
    [42, 'Original'], [{}, 'Original'], [undefined, 'Original'], ['  Roadmap  ', 'Roadmap'], [42, 'Roadmap'],
    // A cleared title saves a blank name (Home shows it as "Untitled plan"); a non-string one keeps it.
    ['   ', ''], [42, ''], [undefined, ''], ['Back', 'Back'], ['', ''],
  ];
  for (const [title, expected] of steps) {
    const state: Record<string, unknown> = { ...b.hello.state, title };
    if (title === undefined) delete state.title;
    b.ws.send(JSON.stringify({ type: 'update', state }));
    assert.deepEqual((await a.next()).state, state);
    assert.equal(await listedName(), expected);
    assert.deepEqual((await api('GET', `/api/plans/${slug}`)).body.state, state);
  }
  a.ws.close();
  b.ws.close();
});

test('ignores malformed plan state from WebSocket updates', async () => {
  const slug = await createPlan('Shape');
  const a = await connect(slug);
  const b = await connect(slug);
  assert.equal((await a.next()).peers, 2);
  const before = (await api('GET', `/api/plans/${slug}`)).body.state;

  b.ws.send(JSON.stringify({ type: 'update', state: [] }));
  b.ws.send(JSON.stringify({ type: 'update', state: { title: 'x' } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, people: {} } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, people: [null, { id: 1 }], assignments: [{ id: 'a' }] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, projects: [{ name: 'No id' }] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, iterations: ['it'] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, iterations: [{ id: before.iterations[0].id }] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, projects: [{ id: 'p1', name: 'No color' }] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, projects: [{ id: 'p1', color: 'sky' }] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, people: [{ id: 'u1' }] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, assignments: [{ id: 'a', personId: 'p', weekId: 'w' }] } }));
  const weekId = `${before.iterations[0].id}:0`;
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, weekNotes: { [weekId]: 5 } } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, weekNotes: [] } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, quarter: { engineers: 5 } } }));
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, quarter: null } }));
  // Updates are handled in order, so the next broadcast must be this valid one.
  const valid = {
    ...before,
    title: 'Valid',
    weekNotes: { [weekId]: 'Offsite' },
    quarter: { engineers: 5, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [{ id: 'b', label: 'Buffer', pct: 5 }] },
  };
  b.ws.send(JSON.stringify({ type: 'update', state: valid }));
  const msg = await a.next();
  assert.deepEqual(msg.state, valid);
  assert.deepEqual((await api('GET', `/api/plans/${slug}`)).body.state, valid);
  a.ws.close();
  b.ws.close();
});

test('acks a malformed WebSocket update with the saved state', async () => {
  const slug = await createPlan('Rejected');
  const b = await connect(slug);
  b.ws.send(JSON.stringify({ type: 'update', state: { ...b.hello.state, people: {} } }));
  assert.deepEqual(await b.next(), { type: 'ack', state: b.hello.state });
  b.ws.close();
});

test('two tabs editing at once both end up showing the saved state', async () => {
  // Like usePlan: a `state` received while an update is unacknowledged was saved before it,
  // so it's ignored; an ack's state replaces what the tab sent.
  const tab = async (slug: string) => {
    const c = await connect(slug);
    let shown = c.hello.state;
    let unacked = 0;
    return {
      c,
      get shown() { return shown; },
      send(state: any) { c.ws.send(JSON.stringify({ type: 'update', state })); shown = state; unacked++; },
      async take() {
        const msg = await c.next();
        if (msg.type === 'state' && unacked === 0) shown = msg.state;
        if (msg.type === 'ack' && --unacked === 0 && msg.state) shown = msg.state;
        return msg;
      },
    };
  };
  for (let round = 0; round < 10; round++) {
    const slug = await createPlan(`Race ${round}`);
    const a = await tab(slug);
    const b = await tab(slug);
    assert.equal((await a.take()).peers, 2);
    a.send({ ...a.shown, title: 'From A' });
    b.send({ ...b.shown, title: 'From B' });
    // Each tab gets its own ack and the other tab's broadcast, in the order the server saved them.
    for (const t of [a, b]) {
      const types = [(await t.take()).type, (await t.take()).type].sort();
      assert.deepEqual(types, ['ack', 'state']);
    }
    const saved = (await api('GET', `/api/plans/${slug}`)).body.state;
    assert.deepEqual(a.shown, saved);
    assert.deepEqual(b.shown, saved);
    a.c.ws.close();
    b.c.ws.close();
  }
});

test('ignores WebSocket messages that are not JSON objects without stopping the server', async () => {
  const slug = await createPlan('Non-object');
  const a = await connect(slug);
  const b = await connect(slug);
  assert.equal((await a.next()).peers, 2);
  const before = (await api('GET', `/api/plans/${slug}`)).body.state;

  for (const raw of ['null', '5', '"update"', '[]', 'true']) b.ws.send(raw);
  const state = { ...before, title: 'Still saving' };
  b.ws.send(JSON.stringify({ type: 'update', state }));
  assert.deepEqual((await a.next()).state, state);
  assert.equal((await api('GET', '/api/health')).status, 200);
  assert.deepEqual((await api('GET', `/api/plans/${slug}`)).body.state, state);
  a.ws.close();
  b.ws.close();
});

test('saves WebSocket updates without iterations whose start date is malformed', async () => {
  const slug = await createPlan('Dates');
  const a = await connect(slug);
  const b = await connect(slug);
  assert.equal((await a.next()).peers, 2);
  const before = (await api('GET', `/api/plans/${slug}`)).body.state;
  const iterations = [
    { id: 'ok', startDate: '0096-02-29' },
    { id: 'word', startDate: 'soon' },
    { id: 'dup', startDate: '2026-01-05' },
    { id: 'dup', startDate: '2026-02-30' },
  ];
  const assignments = [
    { id: 'a1', personId: 'u', weekId: 'ok:0', projectId: 'p' },
    { id: 'a2', personId: 'u', weekId: 'word:1', projectId: 'p' },
    { id: 'a3', personId: 'u', weekId: 'dup:0', projectId: 'p' },
  ];
  const weekNotes = { 'ok:0': 'Keep', 'word:0': 'Drop', 'dup:1': 'Keep too' };
  b.ws.send(JSON.stringify({ type: 'update', state: { ...before, title: 'Edited', iterations, assignments, weekNotes } }));
  const saved = {
    ...before,
    title: 'Edited',
    iterations: [iterations[0], iterations[2]],
    assignments: [assignments[0], assignments[2]],
    weekNotes: { 'ok:0': 'Keep', 'dup:1': 'Keep too' },
  };
  assert.deepEqual((await a.next()).state, saved);
  assert.deepEqual(await b.next(), { type: 'ack', state: saved });
  assert.deepEqual((await api('GET', `/api/plans/${slug}`)).body.state, saved);
  a.ws.close();
  b.ws.close();
});

test('password protects HTTP and WebSocket access', async () => {
  const slug = await createPlan('Secret');
  const set = await api('POST', `/api/plans/${slug}/password`, { newPassword: 'hunter2' });
  assert.equal(set.status, 200);
  const token = set.body.token as string;

  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 401);
  assert.equal((await api('DELETE', `/api/plans/${slug}`)).status, 401);
  assert.equal((await api('POST', `/api/plans/${slug}/unlock`, { password: 'nope' })).status, 401);
  await assert.rejects(connect(slug));

  const unlocked = await api('POST', `/api/plans/${slug}/unlock`, { password: 'hunter2' });
  assert.equal(unlocked.status, 200);
  const loaded = await api('GET', `/api/plans/${slug}`, undefined, unlocked.body.token);
  assert.equal(loaded.status, 200);
  // The unlock names the plan it unlocked, so the browser can bind the token to it.
  assert.equal(typeof unlocked.body.id, 'string');
  assert.equal(unlocked.body.id, loaded.body.id);
  const { ws } = await connect(slug, token);
  ws.close();

  // Changing the password invalidates old tokens.
  const changed = await api('POST', `/api/plans/${slug}/password`, { newPassword: 'better', currentPassword: 'hunter2' });
  assert.equal((await api('GET', `/api/plans/${slug}`, undefined, token)).status, 401);
  assert.equal((await api('GET', `/api/plans/${slug}`, undefined, changed.body.token)).status, 200);

  assert.equal((await api('DELETE', `/api/plans/${slug}`, undefined, changed.body.token)).status, 200);
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 404);

  // A new plan at the same slug, at the same password version, doesn't accept the deleted plan's token.
  const replacement = await api('POST', '/api/plans', { name: 'Secret' });
  assert.equal(replacement.body.slug, slug);
  await api('POST', `/api/plans/${slug}/password`, { newPassword: 'other' });
  const second = await api('POST', `/api/plans/${slug}/password`, { newPassword: 'other2', currentPassword: 'other' });
  assert.notEqual(second.body.token, changed.body.token);
  assert.equal((await api('GET', `/api/plans/${slug}`, undefined, changed.body.token)).status, 401);
  assert.equal((await api('DELETE', `/api/plans/${slug}`, undefined, changed.body.token)).status, 401);
  await assert.rejects(connect(slug, changed.body.token));
  assert.equal((await api('GET', `/api/plans/${slug}`, undefined, second.body.token)).status, 200);
});

test('renames a plan atomically, preserves password access, and closes old sockets', async () => {
  const slug = await createPlan('Rename source');
  const conflictSlug = await createPlan('Already taken');
  const token = (await api('POST', `/api/plans/${slug}/password`, { newPassword: 'hunter2' })).body.token as string;
  const { ws } = await connect(slug, token);
  const closed = new Promise<{ code: number; reason: string }>(resolve => {
    ws.onclose = event => resolve({ code: event.code, reason: event.reason });
  });
  const url = `/api/plans/${slug}/rename`;

  assert.equal((await api('POST', url, { slug: 'another-name' })).status, 401);
  assert.equal((await api('POST', url, { slug: 'another-name' }, 'invalid-token')).status, 401);
  assert.equal((await api('POST', url, { slug: conflictSlug }, token)).status, 409);

  for (const invalidSlug of ['', 'Uppercase', '-leading', 'trailing-', 'two words', 'a'.repeat(81)]) {
    assert.equal((await api('POST', url, { slug: invalidSlug }, token)).status, 400);
  }
  assert.equal((await api('POST', '/api/plans/missing/rename', { slug: 'another-name' })).status, 404);

  const renamed = await api('POST', url, { slug: 'another-name' }, token);
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.slug, 'another-name');
  assert.equal(typeof renamed.body.token, 'string');
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 404);
  assert.equal((await api('GET', '/api/plans/another-name')).status, 401);
  // Tokens are signed over the plan's id, so the one from before the rename still opens it.
  assert.equal((await api('GET', '/api/plans/another-name', undefined, token)).status, 200);
  const saved = await api('GET', '/api/plans/another-name', undefined, renamed.body.token);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.name, 'Rename source');
  assert.equal(saved.body.hasPassword, true);
  assert.deepEqual(saved.body.state.people.map((person: { name: string }) => person.name), ['Person 1', 'Person 2', 'Person 3']);
  assert.deepEqual(await closed, { code: 4404, reason: 'plan_renamed:another-name' });
});

test('an update sent before a tab sees its rename close is saved to the new slug', async () => {
  const slug = await createPlan('In flight');
  const watcher = await connect(slug);
  const ws = new WsClient(`ws://127.0.0.1:${port}/ws/${slug}`);
  const hello = await new Promise<any>(resolve => ws.once('message', data => resolve(JSON.parse(String(data)))));
  // Stop reading so this client can't see the rename close before it sends.
  (ws as any)._socket.pause();
  const closed = new Promise<{ code: number; reason: string }>(resolve => {
    ws.once('close', (code, reason) => resolve({ code, reason: String(reason) }));
  });

  assert.equal((await api('POST', `/api/plans/${slug}/rename`, { slug: 'in-flight-renamed' })).status, 200);
  const follower = await connect('in-flight-renamed');
  const state = { ...hello.state, title: 'Sent during rename' };
  ws.send(JSON.stringify({ type: 'update', state }));
  assert.deepEqual(await follower.next(), { type: 'state', state });
  (ws as any)._socket.resume();

  assert.deepEqual(await closed, { code: 4404, reason: 'plan_renamed:in-flight-renamed' });
  const saved = (await api('GET', '/api/plans/in-flight-renamed')).body;
  assert.deepEqual(saved.state, state);
  assert.equal(saved.name, 'Sent during rename');
  watcher.ws.close();
  follower.ws.close();
});

test('a closing socket follows later renames and never writes to a reused slug', async () => {
  const slug = await createPlan('Chain');
  const ws = new WsClient(`ws://127.0.0.1:${port}/ws/${slug}`);
  const hello = await new Promise<any>(resolve => ws.once('message', data => resolve(JSON.parse(String(data)))));
  (ws as any)._socket.pause();
  const send = (title: string) => ws.send(JSON.stringify({ type: 'update', state: { ...hello.state, title } }));

  assert.equal((await api('POST', `/api/plans/${slug}/rename`, { slug: 'chain-b' })).status, 200);
  assert.equal((await api('POST', '/api/plans/chain-b/rename', { slug: 'chain-c' })).status, 200);
  const reusedB = await createPlan('Reused B');
  assert.equal((await api('POST', `/api/plans/${reusedB}/rename`, { slug: 'chain-b' })).status, 200);
  const watchC = await connect('chain-c');
  send('After two renames');
  assert.equal((await watchC.next()).state.title, 'After two renames');
  assert.equal((await api('GET', '/api/plans/chain-b')).body.name, 'Reused B');

  assert.equal((await api('DELETE', '/api/plans/chain-c')).status, 200);
  const reusedC = await createPlan('Reused C');
  assert.equal((await api('POST', `/api/plans/${reusedC}/rename`, { slug: 'chain-c' })).status, 200);
  const watchReusedC = await connect('chain-c');
  send('After delete');
  await new Promise(r => setTimeout(r, 150));
  assert.equal((await api('GET', '/api/plans/chain-c')).body.name, 'Reused C');
  (ws as any)._socket.resume();
  ws.close();
  watchC.ws.close();
  watchReusedC.ws.close();
});

test('unlock rate limits wrong passwords and resets after a correct one', async () => {
  const lockedSlug = await createPlan('Brute forced');
  await api('POST', `/api/plans/${lockedSlug}/password`, { newPassword: 'hunter2' });
  const unlock = (slug: string, password: string) => api('POST', `/api/plans/${slug}/unlock`, { password });

  for (let i = 0; i < 8; i++) assert.equal((await unlock(lockedSlug, 'nope')).status, 401);
  const limited = await unlock(lockedSlug, 'hunter2');
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error, 'too_many_attempts');

  const resetSlug = await createPlan('Forgetful');
  await api('POST', `/api/plans/${resetSlug}/password`, { newPassword: 'hunter2' });
  for (let i = 0; i < 3; i++) assert.equal((await unlock(resetSlug, 'nope')).status, 401);
  assert.equal((await unlock(resetSlug, 'hunter2')).status, 200);
  for (let i = 0; i < 8; i++) assert.equal((await unlock(resetSlug, 'nope')).status, 401);
});

test('a new plan at a deleted plan\'s slug does not inherit its unlock rate limit', async () => {
  const slug = await createPlan('Reused lockout');
  const unlock = (password: string) => api('POST', `/api/plans/${slug}/unlock`, { password });
  const token = (await api('POST', `/api/plans/${slug}/password`, { newPassword: 'hunter2' })).body.token;
  for (let i = 0; i < 8; i++) assert.equal((await unlock('nope')).status, 401);
  assert.equal((await unlock('hunter2')).status, 429);

  assert.equal((await api('DELETE', `/api/plans/${slug}`, undefined, token)).status, 200);
  assert.equal(await createPlan('Reused lockout'), slug);
  await api('POST', `/api/plans/${slug}/password`, { newPassword: 'swordfish' });
  const unlocked = await unlock('swordfish');
  assert.equal(unlocked.status, 200);
  assert.equal(typeof unlocked.body.token, 'string');
});

test('unlock returns 404 for missing plans and a token for unprotected ones', async () => {
  const missing = await api('POST', '/api/plans/does-not-exist/unlock', { password: 'x' });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, 'not found');

  const slug = await createPlan('Open');
  // No password check or rate limit applies, so repeated wrong passwords still succeed.
  for (let i = 0; i < 9; i++) {
    const res = await api('POST', `/api/plans/${slug}/unlock`, { password: 'nope' });
    assert.equal(res.status, 200);
  }
  const unlocked = await api('POST', `/api/plans/${slug}/unlock`);
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.hasPassword, false);
  assert.equal(typeof unlocked.body.token, 'string');
  assert.ok(unlocked.body.token.length > 0);
  assert.equal((await api('GET', `/api/plans/${slug}`, undefined, unlocked.body.token)).status, 200);
});

test('password endpoint validates, requires auth to change, and removes', async () => {
  assert.equal((await api('POST', '/api/plans/missing/password', { newPassword: 'hunter2' })).status, 404);

  const slug = await createPlan('Lockable');
  const url = `/api/plans/${slug}/password`;
  const tooShort = await api('POST', url, { newPassword: 'abc' });
  assert.equal(tooShort.status, 400);
  assert.equal(tooShort.body.error, 'password_too_short');
  const tooLong = await api('POST', url, { newPassword: 'x'.repeat(257) });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.error, 'password_too_long');
  assert.equal(tooLong.body.message, 'Password must be at most 256 characters.');
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 200);

  const token = (await api('POST', url, { newPassword: 'hunter2' })).body.token as string;
  for (const body of [{ newPassword: null }, { newPassword: null, currentPassword: 'wrong' }]) {
    const denied = await api('POST', url, body);
    assert.equal(denied.status, 401);
    assert.equal(denied.body.error, 'auth_required');
  }
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 401);

  for (const body of [
    { newPassword: 'better', currentPassword: 'wrong' },
    { newPassword: null, currentPassword: 'wrong' },
  ]) {
    const denied = await api('POST', url, body, token);
    assert.equal(denied.status, 401);
    assert.equal(denied.body.error, 'auth_required');
  }

  // A valid token alone is enough to change the password.
  const changed = await api('POST', url, { newPassword: 'better' }, token);
  assert.equal(changed.status, 200);
  assert.equal(changed.body.hasPassword, true);

  const removed = await api('POST', url, { newPassword: null }, changed.body.token);
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.body, { token: null, hasPassword: false });
  const open = await api('GET', `/api/plans/${slug}`);
  assert.equal(open.status, 200);
  assert.equal(open.body.hasPassword, false);
});

test('deletes unprotected plans without a token and ignores missing ones', async () => {
  const slug = await createPlan('Disposable');
  assert.deepEqual(await api('DELETE', `/api/plans/${slug}`), { status: 200, body: { ok: true } });
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 404);
  const list = (await api('GET', '/api/plans')).body as { slug: string }[];
  assert.ok(!list.some(p => p.slug === slug));

  assert.deepEqual(await api('DELETE', '/api/plans/does-not-exist'), { status: 200, body: { ok: true } });
});

test('a DELETE with id deletes only the confirmed plan, and reports it deleted once it is gone', async () => {
  const slug = await createPlan('Confirmed');
  const { id } = (await api('GET', `/api/plans/${slug}`)).body as { id: string };
  assert.equal(typeof id, 'string');
  const other = await createPlan('Other');
  const { id: otherId } = (await api('GET', `/api/plans/${other}`)).body as { id: string };
  assert.notEqual(id, otherId);
  assert.deepEqual(await api('DELETE', `/api/plans/${slug}?id=${otherId}`), { status: 409, body: { error: 'plan_changed' } });
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 200);

  // Renamed away: the old slug no longer names the confirmed plan, which lives on elsewhere.
  const renamed = `${slug}-moved`;
  assert.equal((await api('POST', `/api/plans/${slug}/rename`, { slug: renamed })).status, 200);
  assert.deepEqual(await api('DELETE', `/api/plans/${slug}?id=${id}`), { status: 409, body: { error: 'plan_changed' } });
  // Another plan took the old slug: it isn't the confirmed plan, so it stays.
  assert.equal((await api('POST', `/api/plans/${other}/rename`, { slug })).status, 200);
  assert.deepEqual(await api('DELETE', `/api/plans/${slug}?id=${id}`), { status: 409, body: { error: 'plan_changed' } });
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 200);
  assert.equal((await api('GET', `/api/plans/${renamed}`)).status, 200);

  assert.deepEqual(await api('DELETE', `/api/plans/${renamed}?id=${id}`), { status: 200, body: { ok: true } });
  assert.equal((await api('GET', `/api/plans/${renamed}`)).status, 404);
  // Repeated after a lost reply, at either slug, it is already deleted; the plan now at the old slug stays.
  assert.deepEqual(await api('DELETE', `/api/plans/${renamed}?id=${id}`), { status: 200, body: { ok: true } });
  assert.deepEqual(await api('DELETE', `/api/plans/${slug}?id=${id}`), { status: 200, body: { ok: true } });
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 200);
});

test('deleting a plan closes its open sockets with 4404', { timeout: 5000 }, async () => {
  const slug = await createPlan('Closing');
  const a = await connect(slug);
  const b = await connect(slug);
  const closed = (ws: WebSocket) =>
    new Promise<number>(resolve => ws.addEventListener('close', e => resolve(e.code)));
  const codes = Promise.all([closed(a.ws), closed(b.ws)]);
  assert.equal((await api('DELETE', `/api/plans/${slug}`)).status, 200);
  assert.deepEqual(await codes, [4404, 4404]);
  assert.equal((await api('GET', `/api/plans/${slug}`)).status, 404);
});

test('setting or changing a password closes open sockets and ignores their later updates', { timeout: 5000 }, async () => {
  const slug = await createPlan('Locked later');
  const ws = new WsClient(`ws://127.0.0.1:${port}/ws/${slug}`);
  const hello = await new Promise<any>(resolve => ws.once('message', data => resolve(JSON.parse(String(data)))));
  // Stop reading so this client sends its update before it sees the close.
  (ws as any)._socket.pause();
  const closed = new Promise<{ code: number; reason: string }>(resolve => {
    ws.once('close', (code, reason) => resolve({ code, reason: String(reason) }));
  });

  const set = await api('POST', `/api/plans/${slug}/password`, { newPassword: 'secret1' });
  assert.equal(set.status, 200);
  ws.send(JSON.stringify({ type: 'update', state: { ...hello.state, title: 'hijacked' } }));
  await new Promise(r => setTimeout(r, 150));
  (ws as any)._socket.resume();
  assert.deepEqual(await closed, { code: 4401, reason: 'password_changed' });
  const saved = (await api('GET', `/api/plans/${slug}`, undefined, set.body.token)).body;
  assert.equal(saved.name, 'Locked later');

  // Changing it again closes sockets opened with the old token too.
  const b = await connect(slug, set.body.token);
  const bClosed = new Promise<number>(resolve => b.ws.addEventListener('close', e => resolve(e.code)));
  assert.equal((await api('POST', `/api/plans/${slug}/password`, { newPassword: 'secret2' }, set.body.token)).status, 200);
  assert.equal(await bClosed, 4401);

  // Removing the password leaves open sockets alone.
  const token = (await api('POST', `/api/plans/${slug}/unlock`, { password: 'secret2' })).body.token;
  const c = await connect(slug, token);
  assert.equal((await api('POST', `/api/plans/${slug}/password`, { newPassword: null }, token)).status, 200);
  const state = { ...c.hello.state, title: 'Still open' };
  c.ws.send(JSON.stringify({ type: 'update', state }));
  await new Promise(r => setTimeout(r, 150));
  assert.equal(c.ws.readyState, WebSocket.OPEN);
  assert.equal((await api('GET', `/api/plans/${slug}`)).body.name, 'Still open');
  c.ws.close();
});

test('setting a password revokes a socket still closing after a rename', { timeout: 5000 }, async () => {
  const slug = await createPlan('Renamed then locked');
  const ws = new WsClient(`ws://127.0.0.1:${port}/ws/${slug}`);
  const hello = await new Promise<any>(resolve => ws.once('message', data => resolve(JSON.parse(String(data)))));
  (ws as any)._socket.pause();

  assert.equal((await api('POST', `/api/plans/${slug}/rename`, { slug: 'locked-after-rename' })).status, 200);
  const set = await api('POST', '/api/plans/locked-after-rename/password', { newPassword: 'secret1' });
  assert.equal(set.status, 200);
  ws.send(JSON.stringify({ type: 'update', state: { ...hello.state, title: 'hijacked' } }));
  await new Promise(r => setTimeout(r, 150));
  assert.equal((await api('GET', '/api/plans/locked-after-rename', undefined, set.body.token)).body.name, 'Renamed then locked');
  (ws as any)._socket.resume();
  ws.close();
});

test('drops sockets that stop answering pings and tells the room the new count', { timeout: 10000 }, async () => {
  const at = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), 'planner-heartbeat-'));
  const child = await launch(at, dir, { WS_HEARTBEAT_MS: '150' });
  try {
    const slug = (await api('POST', '/api/plans', { name: 'Heartbeat' }, undefined, at)).body.slug as string;
    const live = await connect(slug, undefined, at);
    // A connection that died without a TCP close never answers pings.
    const silent = new WsClient(`ws://127.0.0.1:${at}/ws/${slug}`, { autoPong: false });
    const closed = new Promise<void>(resolve => silent.once('close', () => resolve()));
    assert.deepEqual(await live.next(), { type: 'peers', peers: 2 });

    await closed;
    assert.deepEqual(await live.next(), { type: 'peers', peers: 1 });

    // A client that answers stays connected across several intervals.
    await new Promise(r => setTimeout(r, 750));
    assert.equal(live.ws.readyState, WebSocket.OPEN);
    live.ws.close();
  } finally {
    await kill(child);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('slug-signed tokens from before plan ids keep working only on plans that existed then', async () => {
  const at = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), 'planner-legacy-token-'));
  const secret = 'legacy-secret';
  const legacy = (slug: string, version: number) =>
    createHmac('sha256', Buffer.from(secret, 'utf8')).update(`${slug}:${version}`).digest('base64url');
  const old = new Database(path.join(dir, 'gantt.db'));
  old.exec(`CREATE TABLE plans (slug TEXT PRIMARY KEY, name TEXT NOT NULL, state TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, password_hash TEXT, password_version INTEGER NOT NULL DEFAULT 0)`);
  const state = JSON.stringify({ title: 'Old', people: [], projects: [], iterations: [], assignments: [] });
  old.prepare('INSERT INTO plans VALUES (?, ?, ?, 0, 0, ?, 1)').run('old-plan', 'Old', state, 'scrypt$00$00');
  old.prepare('INSERT INTO plans VALUES (?, ?, ?, 0, 0, ?, 1)').run('other-plan', 'Other', state, 'scrypt$00$00');
  old.close();
  const child = await launch(at, dir, { PLAN_TOKEN_SECRET: secret });
  try {
    const token = legacy('old-plan', 1);
    assert.equal((await api('GET', '/api/plans/old-plan', undefined, token, at)).status, 200);
    (await connect('old-plan', token, at)).ws.close();
    // A plan created now at a slug never accepts a slug-signed token.
    const slug = (await api('POST', '/api/plans', { name: 'New plan' }, undefined, at)).body.slug as string;
    await api('POST', `/api/plans/${slug}/password`, { newPassword: 'pass1' }, undefined, at);
    assert.equal((await api('GET', `/api/plans/${slug}`, undefined, legacy(slug, 1), at)).status, 401);
    // Changing the old plan's password ends slug-signed tokens for it, even at the next version.
    const changed = await api('POST', '/api/plans/old-plan/password', { newPassword: 'pass2' }, token, at);
    assert.equal(changed.status, 200);
    assert.equal((await api('GET', '/api/plans/old-plan', undefined, legacy('old-plan', 2), at)).status, 401);
    assert.equal((await api('GET', '/api/plans/old-plan', undefined, changed.body.token, at)).status, 200);
    // A renamed old plan doesn't accept slug-signed tokens for its new slug, e.g. one a deleted plan used.
    const renamed = await api('POST', '/api/plans/other-plan/rename', { slug: 'reused-slug' }, legacy('other-plan', 1), at);
    assert.equal(renamed.status, 200);
    assert.equal((await api('GET', '/api/plans/reused-slug', undefined, legacy('reused-slug', 1), at)).status, 401);
    assert.equal((await api('GET', '/api/plans/reused-slug', undefined, renamed.body.token, at)).status, 200);
  } finally {
    await kill(child);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('plans and unlock tokens survive a restart', async () => {
  const slug = await createPlan('Durable');
  const { ws, hello } = await connect(slug);
  const state = { ...hello.state, title: 'Durable v2' };
  ws.send(JSON.stringify({ type: 'update', state }));
  // Wait until the server has stored the update.
  for (let i = 0; i < 50 && (await api('GET', `/api/plans/${slug}`)).body.state.title !== 'Durable v2'; i++) {
    await new Promise(r => setTimeout(r, 20));
  }
  ws.close();
  const token = (await api('POST', `/api/plans/${slug}/password`, { newPassword: 'pass' })).body.token;

  await stop();
  await start();

  const res = await api('GET', `/api/plans/${slug}`, undefined, token);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.state, state);
});

test('reports scope tracking as off and refuses scope requests without a GitHub token', async () => {
  const config = await api('GET', '/api/config');
  assert.equal(config.status, 200);
  assert.equal(config.body.scope.enabled, false);

  const slug = await createPlan('No Scope');
  const url = encodeURIComponent('https://github.com/o/r/issues/1');
  for (const [method, route] of [['GET', 'scope'], ['POST', 'scope/refresh']]) {
    const res = await api(method, `/api/plans/${slug}/${route}?url=${url}`);
    assert.equal(res.status, 503);
    assert.equal(res.body.error, 'not_configured');
  }
});

test('scope endpoints only serve linked issues in allowed repos', async () => {
  // A fake token enables the scope routes; every case here is rejected before any GitHub call.
  const at = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), 'planner-scope-test-'));
  const child = await launch(at, dir, { GITHUB_TOKEN: 'test-token', GITHUB_SCOPE_REPOS: 'acme/allowed' });
  try {
    const call = async (method: string, slug: string, url: string | null, token?: string) => {
      const qs = url === null ? '' : `?url=${encodeURIComponent(url)}`;
      const route = method === 'GET' ? `/api/plans/${slug}/scope${qs}` : `/api/plans/${slug}/scope/refresh${qs}`;
      return api(method, route, undefined, token, at);
    };
    const slug = (await api('POST', '/api/plans', { name: 'Scope' }, undefined, at)).body.slug as string;
    const { ws, hello } = await connect(slug, undefined, at);
    const projects = [
      { id: 'a', name: 'Allowed', color: '#3b82f6', url: 'https://github.com/acme/allowed/issues/1' },
      { id: 'b', name: 'Other repo', color: '#ef4444', url: 'https://github.com/acme/other/issues/2' },
    ];
    ws.send(JSON.stringify({ type: 'update', state: { ...hello.state, projects } }));
    for (let i = 0; i < 50 && (await api('GET', `/api/plans/${slug}`, undefined, undefined, at)).body.state.projects[0]?.url !== projects[0].url; i++) {
      await new Promise(r => setTimeout(r, 20));
    }
    ws.close();
    // Without the saved links, the outside-allowlist case would fail as unlinked, not as disallowed.
    const saved = (await api('GET', `/api/plans/${slug}`, undefined, undefined, at)).body.state.projects;
    assert.deepEqual(saved.map((p: any) => p.url), projects.map(p => p.url));

    const locked = (await api('POST', '/api/plans', { name: 'Scope Locked' }, undefined, at)).body.slug as string;
    assert.equal((await api('POST', `/api/plans/${locked}/password`, { newPassword: 'hunter2' }, undefined, at)).status, 200);

    for (const method of ['GET', 'POST']) {
      const expect = async (res: Promise<{ status: number; body: any }>, status: number, error?: string) => {
        const r = await res;
        assert.equal(r.status, status, `${method} ${JSON.stringify(r.body)}`);
        if (error) assert.equal(r.body.error, error);
      };
      await expect(call(method, 'missing', 'https://github.com/acme/allowed/issues/1'), 404);
      await expect(call(method, locked, 'https://github.com/acme/allowed/issues/1'), 401, 'auth_required');
      await expect(call(method, slug, null), 400, 'bad_url');
      await expect(call(method, slug, 'https://github.com/acme/allowed/pull/1'), 400, 'bad_url');
      await expect(call(method, slug, 'https://github.com/acme/allowed/issues/99'), 403, 'not_linked');
      await expect(call(method, slug, 'https://github.com/acme/other/issues/2'), 403, 'not_linked');
    }
  } finally {
    await kill(child);
    rmSync(dir, { recursive: true, force: true });
  }
});
