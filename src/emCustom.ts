export type CustomEmCommit =
  | { type: 'none' }
  | { type: 'change'; value: number | undefined }
  | { type: 'reset'; text: string };

/** The custom box's text for a saved estimate: blank when it's empty or a chip. */
export function customEmText(value: number | undefined, chips: readonly number[]): string {
  return value != null && !chips.includes(value) ? String(value) : '';
}

/**
 * What committing the custom estimate box does. An emptied box clears a saved
 * custom estimate; an invalid value puts the saved one back. A number input
 * reports malformed text such as `1e` or `-` as `''` with `badInput` set, so
 * that counts as invalid, not as an emptied box.
 */
export function commitCustomEm(
  text: string,
  value: number | undefined,
  chips: readonly number[],
  badInput = false,
): CustomEmCommit {
  if (badInput) return { type: 'reset', text: customEmText(value, chips) };
  if (text.trim() === '') {
    return customEmText(value, chips) !== '' ? { type: 'change', value: undefined } : { type: 'none' };
  }
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return { type: 'reset', text: customEmText(value, chips) };
  return { type: 'change', value: n };
}
