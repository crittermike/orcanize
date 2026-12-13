import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PANEL, clampPanelHeight, panelMaxHeight, parsePanelPrefs } from '../src/panelPrefs.ts';

test('keeps a well-formed saved panel size', () => {
  assert.deepEqual(parsePanelPrefs('{"collapsed":true,"height":410}'), { collapsed: true, height: 410 });
});

test('falls back to the default for missing, malformed or wrongly shaped values', () => {
  for (const raw of [null, '', 'null', '42', '[]', '{', '{"collapsed":true}', '{"collapsed":"yes","height":300}', '{"collapsed":false,"height":"300"}', '{"collapsed":false,"height":null}']) {
    assert.deepEqual(parsePanelPrefs(raw), DEFAULT_PANEL, String(raw));
  }
});

test('clamps the panel height between the minimum and the viewport-based maximum', () => {
  assert.equal(clampPanelHeight(100, 900), 160);
  assert.equal(clampPanelHeight(400, 900), 400);
  assert.equal(clampPanelHeight(800, 900), 680);
  assert.equal(clampPanelHeight(300, 300), 160);
  assert.equal(panelMaxHeight(300), 160);
});
