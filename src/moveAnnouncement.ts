/** What a polite status region says after a keyboard move, e.g. "Beta moved to 1 of 3". */
export function movedMessage(name: string, index: number, total: number): string {
  return `${name} moved to ${index + 1} of ${total}`;
}
