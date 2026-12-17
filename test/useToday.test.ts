import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localISODate } from '../src/useToday.ts';

test('localISODate zero-pads months and days below 10', () => {
  assert.equal(localISODate(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(localISODate(new Date(2026, 10, 30)), '2026-11-30');
});

test('localISODate uses the local calendar day, not UTC', () => {
  assert.equal(localISODate(new Date(2026, 2, 9, 23, 30)), '2026-03-09');
  assert.equal(localISODate(new Date(2026, 2, 9, 0, 30)), '2026-03-09');
});

test('localISODate pads years below 1000 to four digits', () => {
  const d = new Date(2026, 6, 4);
  d.setFullYear(5);
  assert.equal(localISODate(d), '0005-07-04');
});
