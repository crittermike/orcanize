import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtReleaseDate } from '../src/releaseDate.ts';

const now = new Date(2026, 11, 17);

test('a ship date this year has no year', () => {
  assert.equal(fmtReleaseDate('2026-01-12', now), 'Jan 12');
});

test('a ship date in another year shows its year', () => {
  assert.equal(fmtReleaseDate('2027-01-12', now), 'Jan 12, 2027');
  assert.equal(fmtReleaseDate('2025-12-29', now), 'Dec 29, 2025');
});

test('years 0001-0099 are not read as 1900s', () => {
  assert.equal(fmtReleaseDate('0042-03-05', now), 'Mar 5, 42');
});

test('a malformed date is shown as stored', () => {
  assert.equal(fmtReleaseDate('soon', now), 'soon');
});
