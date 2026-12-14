import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitCustomEm, customEmText } from '../src/emCustom.ts';

const CHIPS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

test('an emptied box clears a saved custom estimate', () => {
  assert.deepEqual(commitCustomEm('', 7, CHIPS), { type: 'change', value: undefined });
});

test('an empty box leaves no estimate or a chip estimate alone', () => {
  assert.deepEqual(commitCustomEm('', undefined, CHIPS), { type: 'none' });
  assert.deepEqual(commitCustomEm('', 2, CHIPS), { type: 'none' });
});

test('an invalid value puts back the saved estimate', () => {
  assert.deepEqual(commitCustomEm('-3', 7, CHIPS), { type: 'reset', text: '7' });
  assert.deepEqual(commitCustomEm('-3', 2, CHIPS), { type: 'reset', text: '' });
  assert.deepEqual(commitCustomEm('abc', undefined, CHIPS), { type: 'reset', text: '' });
});

test('malformed number input puts back the saved estimate instead of clearing it', () => {
  assert.deepEqual(commitCustomEm('', 7, CHIPS, true), { type: 'reset', text: '7' });
  assert.deepEqual(commitCustomEm('', undefined, CHIPS, true), { type: 'reset', text: '' });
});

test('a valid value is saved, including chip values', () => {
  assert.deepEqual(commitCustomEm('7.5', undefined, CHIPS), { type: 'change', value: 7.5 });
  assert.deepEqual(commitCustomEm('2', 7, CHIPS), { type: 'change', value: 2 });
  assert.equal(customEmText(2, CHIPS), '');
  assert.equal(customEmText(7, CHIPS), '7');
});
