import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRINT_PAGE_WIDTH, printScale } from '../src/printFit.ts';

test('printScale shrinks only a chart wider than the page', () => {
  assert.equal(printScale(500), 1);
  assert.equal(printScale(PRINT_PAGE_WIDTH), 1);
  assert.equal(printScale(1960), 0.5);
  // Rounded down, so the scaled chart never ends up a fraction wider than the page.
  assert.ok(printScale(3000) * 3000 <= PRINT_PAGE_WIDTH);
  assert.equal(printScale(0), 1);
  assert.equal(printScale(NaN), 1);
});
