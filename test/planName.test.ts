import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutName, planLabel } from '../src/planName.ts';

test('planLabel falls back for a blank or whitespace-only name', () => {
  assert.equal(planLabel(''), 'Untitled plan');
  assert.equal(planLabel('   '), 'Untitled plan');
  assert.equal(planLabel(undefined), 'Untitled plan');
});

test('planLabel keeps a non-blank name', () => {
  assert.equal(planLabel('Q1 plan'), 'Q1 plan');
});

test('cutName never ends on half of a surrogate pair', () => {
  assert.equal(cutName('ab😀', 3), 'ab');
  assert.equal(cutName('ab😀', 4), 'ab😀');
  assert.equal(cutName('😀😀', 1), '');
});

test('cutName keeps text within the limit unchanged', () => {
  assert.equal(cutName('abc', 10), 'abc');
  assert.equal(cutName('', 5), '');
});
