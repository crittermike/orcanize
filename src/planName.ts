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
