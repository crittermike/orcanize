// Names in text pasted into a person's name: one per non-blank line, using only the
// first tab-separated cell (a row copied from a spreadsheet). A single row with a tab
// gives just its first cell, even an empty one. Null for a single plain name, so that
// paste behaves like any other.
export function pastedNames(text: string): string[] | null {
  const lines = text.split(/\r\n|\r|\n/).filter(line => line.trim() !== '');
  if (lines.length === 1 && lines[0].includes('\t')) return [lines[0].split('\t')[0].trim()];
  const names = lines
    .map(line => line.split('\t')[0].trim())
    .filter(name => name !== '');
  return names.length > 1 ? names : null;
}

/** What a polite status region says after a pasted list added people, e.g. "Added 2 people after Ada". */
export function pastedPeopleMessage(count: number, name: string): string {
  return `Added ${count} ${count === 1 ? 'person' : 'people'} after ${name}`;
}
