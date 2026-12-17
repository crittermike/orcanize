export const COLLAPSED_ITERATIONS_KEY = 'gantt-maker-collapsed-iterations-v1';

const parseBySlug = (raw: string | null): Record<string, unknown> | null => {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
};

const ownEntry = (bySlug: Record<string, unknown>, slug: string): boolean =>
  Object.prototype.hasOwnProperty.call(bySlug, slug);

/**
 * Whether the stored collapsed-iterations object has an entry for `slug`, even an
 * empty one (the user already chose, so past iterations aren't auto-collapsed).
 * Own keys only: `'constructor' in {}` is true, and `constructor` is a valid slug.
 */
export function hasCollapsedEntry(raw: string | null, slug: string): boolean {
  const bySlug = parseBySlug(raw);
  return !!bySlug && ownEntry(bySlug, slug);
}

/** The iteration IDs stored as collapsed for `slug`, ignoring non-string entries. */
export function collapsedIdsIn(raw: string | null, slug: string): Set<string> {
  const bySlug = parseBySlug(raw);
  if (!bySlug || !ownEntry(bySlug, slug)) return new Set();
  const ids = bySlug[slug];
  if (!Array.isArray(ids)) return new Set();
  return new Set(ids.filter((id): id is string => typeof id === 'string'));
}

/**
 * The stored collapsed-iterations object with `oldSlug`'s entry moved to `newSlug`,
 * or `null` when nothing should change. An entry already saved for `newSlug` is kept,
 * and the old one is dropped either way.
 */
export function renameCollapsedEntry(raw: string | null, oldSlug: string, newSlug: string): string | null {
  if (!raw || oldSlug === newSlug) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const bySlug = parsed as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(bySlug, oldSlug)) return null;
  const { [oldSlug]: moved, ...rest } = bySlug;
  if (!Object.prototype.hasOwnProperty.call(rest, newSlug)) rest[newSlug] = moved;
  return JSON.stringify(rest);
}

export function renameCollapsedIterations(oldSlug: string, newSlug: string) {
  try {
    const next = renameCollapsedEntry(localStorage.getItem(COLLAPSED_ITERATIONS_KEY), oldSlug, newSlug);
    if (next !== null) localStorage.setItem(COLLAPSED_ITERATIONS_KEY, next);
  } catch {
    // ignore blocked or full storage
  }
}
