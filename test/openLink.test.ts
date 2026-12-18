import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openLinkLabel, openLinkTitle } from '../src/openLink.ts';

test('openLinkLabel names the item and says when the link is on GitHub', () => {
  assert.equal(openLinkLabel('Alpha', 'https://github.com/o/r/issues/1'), 'Open Alpha on GitHub');
  assert.equal(openLinkLabel('Alpha', 'https://example.com/a'), 'Open Alpha link');
  assert.equal(openLinkLabel('Alpha', 'https://www.github.com/a/b/issues/1'), 'Open Alpha on GitHub');
  assert.equal(openLinkLabel('Alpha', 'https://WWW.GitHub.com/a/b/issues/1'), 'Open Alpha on GitHub');
  assert.equal(openLinkLabel('Alpha', 'https://gist.github.com/x'), 'Open Alpha link');
  assert.equal(openLinkLabel('Alpha', 'https://notgithub.com/x'), 'Open Alpha link');
  assert.equal(openLinkLabel('M1', 'mailto:a@b.c'), 'Open M1 link');
});

test('openLinkTitle shows the link it opens', () => {
  assert.equal(openLinkTitle('https://example.com/a'), 'Open https://example.com/a');
});
