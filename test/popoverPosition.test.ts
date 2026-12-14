import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placePopover } from '../src/popoverPosition.ts';

const size = { width: 280, height: 340 };

test('placePopover opens below the trigger when it fits, and above when only that fits', () => {
  const vp = { width: 1200, height: 900 };
  assert.deepEqual(placePopover({ top: 100, bottom: 130, left: 50 }, size, vp, 6), { top: 136, left: 50, width: 280, maxHeight: 340 });
  assert.deepEqual(placePopover({ top: 700, bottom: 730, left: 50 }, size, vp, 6), { top: 354, left: 50, width: 280, maxHeight: 340 });
});

test('placePopover pins to the viewport instead of opening above its top edge', () => {
  const p = placePopover({ top: 270, bottom: 300, left: 50 }, size, { width: 1200, height: 500 }, 6);
  assert.deepEqual(p, { top: 152, left: 50, width: 280, maxHeight: 340 });
});

test('placePopover shrinks a popover taller than the viewport so it scrolls inside the margins', () => {
  const p = placePopover({ top: 150, bottom: 180, left: 50 }, size, { width: 1200, height: 300 }, 6);
  assert.deepEqual(p, { top: 8, left: 50, width: 280, maxHeight: 284 });
});

test('placePopover keeps the popover off the left and right edges', () => {
  const vp = { width: 600, height: 900 };
  assert.equal(placePopover({ top: 0, bottom: 20, left: 500 }, size, vp, 6).left, 312);
  assert.equal(placePopover({ top: 0, bottom: 20, left: 4 }, size, vp, 4, -8).left, 8);
});

test('placePopover narrows a popover wider than the viewport so both edges stay inside the margins', () => {
  const p = placePopover({ top: 0, bottom: 20, left: 0 }, size, { width: 200, height: 900 }, 6);
  assert.equal(p.left, 8);
  assert.equal(p.width, 184);
  assert.equal(p.left + p.width, 192);
});
