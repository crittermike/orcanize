import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorName, darkBgFor, inkFor } from '../src/palette.ts';

test('inkFor and darkBgFor return the paired colors for a palette color', () => {
  assert.equal(inkFor('#fecaca'), '#7f1d1d');
  assert.equal(darkBgFor('#fed7aa'), '#9a3412');
});

test('palette lookups ignore case', () => {
  assert.equal(inkFor('#FECACA'), '#7f1d1d');
  assert.equal(darkBgFor('#FECACA'), '#7f1d1d');
});

test('unknown colors fall back to slate ink and their own background', () => {
  assert.equal(inkFor('#123456'), '#1e293b');
  assert.equal(darkBgFor('#123456'), '#123456');
});

test('colorName names palette colors for screen readers, ignoring case', () => {
  assert.equal(colorName('#FECACA'), 'rose');
  assert.equal(colorName('#e2e8f0'), 'slate');
  assert.equal(colorName('#123456'), 'custom');
});
