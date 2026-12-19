const STORAGE_KEY = 'plan-ids-v1';

type Stored = Record<string, string>;

// Without a prototype, a slug like `constructor` never reads an inherited value.
function read(): Stored {
  const out = Object.create(null) as Stored;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
    for (const [slug, id] of Object.entries(parsed)) {
      if (typeof id === 'string') out[slug] = id;
    }
  } catch {}
  return out;
}

function write(s: Stored) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {}
}

/**
 * Records which plan (its permanent server id) this browser last loaded or unlocked at `slug`, so
 * a deletion's cleanup removes the token and recent-plans entry only while they still belong to
 * the deleted plan, not to a plan that took the slug since.
 */
export function notePlanId(slug: string, id: string) {
  const s = read();
  if (s[slug] === id) return;
  s[slug] = id;
  write(s);
}

/** The plan id this browser last saw at `slug`, or null when it has none on record. */
export function knownPlanId(slug: string): string | null {
  return read()[slug] ?? null;
}

/**
 * Moves the record of the renamed plan `id` from `oldSlug` to `newSlug`. A record at `oldSlug` naming
 * another plan (one that took the old slug since, opened in another tab) stays where it is; the
 * renamed plan is recorded at `newSlug` either way.
 */
export function renamePlanId(oldSlug: string, newSlug: string, id: string | null) {
  const s = read();
  const moving = id ?? s[oldSlug];
  if (moving == null) return;
  if (s[oldSlug] === moving) delete s[oldSlug];
  s[newSlug] = moving;
  write(s);
}

/** Forgets `slug`'s record, only while it still names `id`. */
export function forgetPlanId(slug: string, id: string) {
  const s = read();
  if (s[slug] !== id) return;
  delete s[slug];
  write(s);
}
