import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PANEL, parsePanelPrefs } from '../src/panelPrefs.ts';

test('keeps a well-formed saved panel size', () => {
  assert.deepEqual(parsePanelPrefs('{"collapsed":true,"height":410}'), { collapsed: true, height: 410 });
});

test('falls back to the default for missing, malformed or wrongly shaped values', () => {
  for (const raw of [null, '', 'null', '42', '[]', '{', '{"collapsed":true}', '{"collapsed":"yes","height":300}', '{"collapsed":false,"height":"300"}', '{"collapsed":false,"height":null}']) {
    assert.deepEqual(parsePanelPrefs(raw), DEFAULT_PANEL, String(raw));
  }
});
