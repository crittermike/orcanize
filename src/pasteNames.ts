// Names in text pasted into a person's name: one per non-blank line, using only the
// first tab-separated cell (a row copied from a spreadsheet). Null for a single name,
// so that paste behaves like any other.
export function pastedNames(text: string): string[] | null {
  const names = text
    .split(/\r\n|\r|\n/)
    .map(line => line.split('\t')[0].trim())
    .filter(name => name !== '');
  return names.length > 1 ? names : null;
}

/** What a polite status region says after a pasted list added people, e.g. "Added 2 people after Ada". */
export function pastedPeopleMessage(count: number, name: string): string {
  return `Added ${count} ${count === 1 ? 'person' : 'people'} after ${name}`;
}
