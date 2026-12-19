import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pastedNames, pastedPeopleMessage } from '../src/pasteNames.ts';
import { personLabel } from '../src/personLabel.ts';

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
  assert.deepEqual(pastedNames('\tEngineer'), ['']);
});

test('pastedNames never leaves a multi-row spreadsheet paste to the browser', () => {
  assert.deepEqual(pastedNames('Ada\tEngineer\n\tManager'), ['Ada']);
  assert.deepEqual(pastedNames('Ada\n\tEngineer'), ['Ada']);
  assert.deepEqual(pastedNames('\tEngineer\nGrace\tManager'), ['Grace']);
  assert.deepEqual(pastedNames('\ta\n\tb'), ['']);
  assert.deepEqual(pastedNames('Ada\n\t'), ['Ada']);
  assert.deepEqual(pastedNames('\t\n\t'), ['']);
});

test('pastedPeopleMessage counts the added people after the pasted name', () => {
  assert.equal(pastedPeopleMessage(1, 'Ada'), 'Added 1 person after Ada');
  assert.equal(pastedPeopleMessage(3, 'Ada'), 'Added 3 people after Ada');
  assert.equal(pastedPeopleMessage(2, personLabel({ name: '  ' })), 'Added 2 people after Unnamed person');
});
