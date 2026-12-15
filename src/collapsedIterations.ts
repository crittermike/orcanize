export const COLLAPSED_ITERATIONS_KEY = 'gantt-maker-collapsed-iterations-v1';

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
