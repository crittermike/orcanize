import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSlugInput } from '../src/slugInput.ts';

test('parseSlugInput trims surrounding whitespace and lowercases', () => {
  assert.equal(parseSlugInput(' New-Slug '), 'new-slug');
  assert.equal(parseSlugInput('q1-plan\n'), 'q1-plan');
  assert.equal(parseSlugInput('Q1-Plan'), 'q1-plan');
});

test('parseSlugInput still rejects other characters and overlong slugs', () => {
  for (const bad of ['bad slug', 'bad_slug', 'café', '-a', 'a--b', '', '   ', 'a'.repeat(81)]) {
    assert.equal(parseSlugInput(bad), null, JSON.stringify(bad));
  }
  assert.equal(parseSlugInput('a'.repeat(80)), 'a'.repeat(80));
});
