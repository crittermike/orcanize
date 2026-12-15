import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planLabel } from '../src/planName.ts';

test('planLabel falls back for a blank or whitespace-only name', () => {
  assert.equal(planLabel(''), 'Untitled plan');
  assert.equal(planLabel('   '), 'Untitled plan');
  assert.equal(planLabel(undefined), 'Untitled plan');
});

test('planLabel keeps a non-blank name', () => {
  assert.equal(planLabel('Q1 plan'), 'Q1 plan');
});
