/**
 * Whether a keydown belongs to an IME composition, such as the Enter that
 * confirms a Japanese, Chinese or Korean conversion. Safari reports that
 * Enter with `isComposing` false but `keyCode` 229.
 */
export function isImeEnter(e: { keyCode: number; nativeEvent: { isComposing?: boolean } }): boolean {
  return e.nativeEvent.isComposing === true || e.keyCode === 229;
}
