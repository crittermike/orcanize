import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pastedNames } from '../src/pasteNames.ts';

test('pastedNames returns one trimmed name per non-blank line', () => {
  assert.deepEqual(pastedNames('Ada\nGrace\n\n  Linus  \n'), ['Ada', 'Grace', 'Linus']);
  assert.deepEqual(pastedNames('Ada\r\nGrace\rLinus'), ['Ada', 'Grace', 'Linus']);
});

test('pastedNames uses only the first cell of tab-separated lines', () => {
  assert.deepEqual(pastedNames('Ada\tEngineer\nGrace\tManager'), ['Ada', 'Grace']);
});

test('pastedNames returns null for a single name', () => {
  assert.equal(pastedNames('Ada'), null);
  assert.equal(pastedNames('\nAda\n\n'), null);
  assert.equal(pastedNames(''), null);
});

test('pastedNames keeps only the first cell of a single spreadsheet row', () => {
  assert.deepEqual(pastedNames('Ada\tEngineer'), ['Ada']);
  assert.deepEqual(pastedNames('  Ada \tEngineer\n'), ['Ada']);
  assert.equal(pastedNames('Ada\n\tEngineer'), null);
});
