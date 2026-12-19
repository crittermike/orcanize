import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameInitial } from '../src/nameInitial.ts';

test('nameInitial uppercases the first letter of a plain name', () => {
  assert.equal(nameInitial('alpha'), 'A');
  assert.equal(nameInitial('  beta'), 'B');
});

test('nameInitial keeps an emoji, flag or ZWJ sequence whole', () => {
  assert.equal(nameInitial('🚀 Launch'), '🚀');
  assert.equal(nameInitial('🇺🇸 Expansion'), '🇺🇸');
  assert.equal(nameInitial('👩‍💻 Dev tools'), '👩‍💻');
});

test('nameInitial falls back to a dot for a blank name', () => {
  assert.equal(nameInitial(''), '·');
  assert.equal(nameInitial('   '), '·');
});

test('nameInitial keeps a character whose uppercase is several letters', () => {
  assert.equal(nameInitial('ßeta'), 'ß');
  assert.equal(nameInitial('ﬁnance'), 'ﬁ');
});
