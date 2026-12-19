const STORAGE_KEY = 'allocation-planner.visited.v1';

export type VisitedRecord = {
  slug: string;
  visitedAt: number;
};

type Stored = Record<string, number>;

// Without a prototype, a slug like `constructor` never reads an inherited value.
function emptyStored(): Stored {
  return Object.create(null) as Stored;
}

function read(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStored();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyStored();
    const out = emptyStored();
    for (const [slug, visitedAt] of Object.entries(parsed)) {
      if (typeof visitedAt === 'number' && Number.isFinite(visitedAt)) out[slug] = visitedAt;
    }
    return out;
  } catch {
    return emptyStored();
  }
}

function write(s: Stored) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore quota / privacy mode failures
  }
}

export function recordVisit(slug: string) {
  if (!slug) return;
  const s = read();
  s[slug] = Date.now();
  write(s);
}

export function getVisited(): VisitedRecord[] {
  const s = read();
  return Object.entries(s)
    .map(([slug, visitedAt]) => ({ slug, visitedAt }))
    .sort((a, b) => b.visitedAt - a.visitedAt);
}

/** When this browser last opened the plan at `slug`, or null if it isn't in the recent plans. */
export function visitedAtOf(slug: string): number | null {
  const s = read();
  return Object.prototype.hasOwnProperty.call(s, slug) ? s[slug] : null;
}

export function forgetVisit(slug: string) {
  const s = read();
  if (slug in s) {
    delete s[slug];
    write(s);
  }
}

/** Fired on `window` when another part of this tab, not Home itself, changes the visits (a deleted plan's
 *  visit is forgotten), so a mounted Home updates its Recent plans. */
export const VISITS_CHANGED_EVENT = 'visits-changed';

export function announceVisitsChanged() {
  window.dispatchEvent(new Event(VISITS_CHANGED_EVENT));
}

export function renameVisit(oldSlug: string, newSlug: string) {
  const s = read();
  if (oldSlug in s) {
    s[newSlug] = Math.max(s[oldSlug], s[newSlug] ?? 0);
    delete s[oldSlug];
    write(s);
  }
}

/**
 * Puts back a visit `forgetVisit` removed, with its original time, so Home's Recent plans
 * lists it in its old place. A newer visit made meanwhile (the plan was opened again) wins.
 */
export function restoreVisit({ slug, visitedAt }: VisitedRecord) {
  if (!slug || !Number.isFinite(visitedAt)) return;
  const s = read();
  if (slug in s && s[slug] >= visitedAt) return;
  s[slug] = visitedAt;
  write(s);
}
