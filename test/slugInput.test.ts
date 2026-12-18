import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearPendingRename, hasPendingRename, notePendingRename, parseSlugInput, renamedUrlMessage, SLUG_RULE_MESSAGE } from '../src/slugInput.ts';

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

test('SLUG_RULE_MESSAGE explains the hyphen rule and length limit that parseSlugInput enforces', () => {
  assert.match(SLUG_RULE_MESSAGE, /single hyphens between words/);
  assert.match(SLUG_RULE_MESSAGE, /not at the start or end/);
  assert.match(SLUG_RULE_MESSAGE, /up to 80 characters/);
  for (const bad of ['-q1', 'q1-', 'q1--plan']) assert.equal(parseSlugInput(bad), null, bad);
});

test('renamedUrlMessage names the new URL', () => {
  assert.equal(renamedUrlMessage('q1-plan'), 'URL changed to /q1-plan');
});

test('a pending rename is confirmed only at its slug, shortly after it was made', () => {
  notePendingRename('new-slug', 1000);
  assert.equal(hasPendingRename('other', 1000), false);
  assert.equal(hasPendingRename('new-slug', 1000 + 10_000), true);
  assert.equal(hasPendingRename('new-slug', 1000 + 10_001), false);
  clearPendingRename();
  assert.equal(hasPendingRename('new-slug', 1000), false);
});
