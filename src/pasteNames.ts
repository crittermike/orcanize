// Names in text pasted into a person's name: one per non-blank line, using only the
// first tab-separated cell (rows copied from a spreadsheet). A spreadsheet paste (any
// tab, even in an otherwise blank row) never falls back to the browser, which would
// keep the tabs: it gives its non-empty first cells, or one empty name when every first
// cell is blank. Null for a single plain name, so that paste behaves like any other.
export function pastedNames(text: string): string[] | null {
  const names = text
    .split(/\r\n|\r|\n/)
    .map(line => line.split('\t')[0].trim())
    .filter(name => name !== '');
  if (text.includes('\t')) return names.length > 0 ? names : [''];
  return names.length > 1 ? names : null;
}

/** What a polite status region says after a pasted list added people, e.g. "Added 2 people after Ada". */
export function pastedPeopleMessage(count: number, name: string): string {
  return `Added ${count} ${count === 1 ? 'person' : 'people'} after ${name}`;
}
