type KeyLike = { keyCode: number; isComposing?: boolean; nativeEvent?: { isComposing?: boolean } };

/**
 * Whether a keydown (a DOM event, or React's with `nativeEvent`) belongs to an
 * IME composition, such as the Enter that confirms or the Escape that cancels
 * a Japanese, Chinese or Korean conversion. Safari reports such keys with
 * `isComposing` false but `keyCode` 229.
 */
export function isImeKey(e: KeyLike): boolean {
  return e.isComposing === true || e.nativeEvent?.isComposing === true || e.keyCode === 229;
}

export const isImeEnter = isImeKey;

/** An Escape that should close or cancel: not one that cancels an IME conversion. */
export function isPlainEscape(e: KeyLike & { key: string }): boolean {
  return e.key === 'Escape' && !isImeKey(e);
}
