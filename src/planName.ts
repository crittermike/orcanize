/** Longest plan name the server stores (`MAX_NAME_LENGTH` in `server/index.js`). Keep the two in sync. */
export const MAX_PLAN_NAME_LENGTH = 200;

/** `text` cut to at most `max` UTF-16 code units, never ending on half of a surrogate pair (e.g. an emoji). Mirrors `cutName` in `server/index.js`. */
export function cutName(text: string, max: number): string {
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** A plan's display name on Home; a cleared title saves a blank name, shown as "Untitled plan". */
export function planLabel(name: string | null | undefined): string {
  return name?.trim() || 'Untitled plan';
}

/**
 * `title` (or "Untitled plan", as `planLabel` shows a blank one) plus ` (<word>)`, shortening the title so the
 * suffix always fits in `MAX_PLAN_NAME_LENGTH`. A title already ending in that suffix, in any case, gets just one.
 */
export function suffixedPlanName(title: string, word: string): string {
  const suffix = ` (${word})`;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const trimmed = title.trim().replace(new RegExp(`(?:\\s+\\(${escaped}\\))+$`, 'i'), '');
  const base = cutName(planLabel(trimmed), MAX_PLAN_NAME_LENGTH - suffix.length).trimEnd();
  return `${base}${suffix}`;
}
