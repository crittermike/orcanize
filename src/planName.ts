/** Longest plan name the server stores (`MAX_NAME_LENGTH` in `server/index.js`). Keep the two in sync. */
export const MAX_PLAN_NAME_LENGTH = 200;

/** A plan's display name on Home; a cleared title leaves the stored name blank. */
export function planLabel(name: string | null | undefined): string {
  return name?.trim() || 'Untitled plan';
}
