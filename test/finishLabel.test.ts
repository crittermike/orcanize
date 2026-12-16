import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishCellText } from '../src/finishLabel.ts';
import type { FinishForecast, Projection } from '../src/scope.ts';

const p = (date: string | null, weeks = 4): Projection => ({ weeks, date });
const range = (fastest: Projection | null, slowest: Projection | null): FinishForecast => ({
  central: fastest,
  fastest,
  slowest,
  isRange: true,
});

test('a range across months keeps both months', () => {
  assert.equal(finishCellText(range(p('2026-04-01'), p('2026-04-15'))), 'Mar 30–Apr 13');
});

test('a range within one month drops the repeated month', () => {
  assert.equal(finishCellText(range(p('2026-03-03'), p('2026-03-18'))), 'Mar 2–16');
});

test('a range within one week shows that week once', () => {
  assert.equal(finishCellText(range(p('2026-03-31'), p('2026-04-03'))), 'Mar 30');
});

test('a fastest finish more than a year out reads "1 year+", not "Not finishing"', () => {
  assert.equal(finishCellText(range(p(null, 80), null)), '1 year+');
});

test('a range where some scenario never finishes is marked with "+"', () => {
  assert.equal(finishCellText(range(p('2026-04-01'), null)), 'Mar 30+');
});

test('a range with no finishing scenario reads "Not finishing"', () => {
  assert.equal(finishCellText(range(null, null)), 'Not finishing');
});

test('a single forecast shows its week, "1 year+" or "Not finishing"', () => {
  const single = (central: Projection | null): FinishForecast => ({ central, fastest: central, slowest: central, isRange: false });
  assert.equal(finishCellText(single(p('2026-04-01'))), 'Mar 30');
  assert.equal(finishCellText(single(p(null, 80))), '1 year+');
  assert.equal(finishCellText(single(null)), 'Not finishing');
});
