// Names in text pasted into a person's name: one per non-blank line, using only the
// first tab-separated cell (a row copied from a spreadsheet). A single row with a tab
// gives just its first cell. Null for a single plain name, so that paste behaves like
// any other.
export function pastedNames(text: string): string[] | null {
  const lines = text.split(/\r\n|\r|\n/).filter(line => line.trim() !== '');
  const names = lines
    .map(line => line.split('\t')[0].trim())
    .filter(name => name !== '');
  if (names.length > 1) return names;
  return names.length === 1 && lines.length === 1 && lines[0].includes('\t') ? names : null;
}
