import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeHref } from '../src/safeHref.ts';

test('safeHref keeps http(s) and mailto links', () => {
  assert.equal(safeHref('https://github.com/o/r/issues/1'), 'https://github.com/o/r/issues/1');
  assert.equal(safeHref('http://example.com'), 'http://example.com');
  assert.equal(safeHref(' https://example.com/a '), 'https://example.com/a');
  assert.equal(safeHref('mailto:a@example.com'), 'mailto:a@example.com');
  assert.equal(safeHref('HTTPS://example.com'), 'HTTPS://example.com');
});

test('safeHref rejects script, data, relative and malformed links', () => {
  for (const url of [
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '/relative/path',
    'example.com',
    'not a url',
    'https:example.com',
    'http:/example.com',
    '',
    undefined,
    42,
    { href: 'https://example.com' },
  ]) {
    assert.equal(safeHref(url), undefined, String(url));
  }
});
