/** What a polite status region says after a keyboard move, e.g. "Beta moved to 1 of 3". */
export function movedMessage(name: string, index: number, total: number): string {
  return `${name} moved to ${index + 1} of ${total}`;
}

/**
 * The status text to show for `message` when the region shows `previous`. Screen readers skip a live
 * region whose text didn't change, so a repeat of the same message (move, Undo, same move) toggles a
 * trailing no-break space to make the text differ while reading the same.
 */
export function repeatSafeStatus(previous: string, message: string): string {
  return previous === message ? `${message}\u00a0` : message;
}

/** The status text once `message` no longer applies: empty if the region still shows it, else unchanged. */
export function clearedStatus(previous: string, message: string): string {
  return previous === message || previous === `${message}\u00a0` ? '' : previous;
}
