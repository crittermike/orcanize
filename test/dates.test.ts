import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'America/New_York';
const { initialIterationDates, toISODate } = await import('../server/dates.js');

const dayOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

test('initial iterations stay on Mondays 14 days apart across a DST fall-back', () => {
  assert.deepEqual(
    initialIterationDates(new Date(2026, 9, 26, 0, 30)),
    ['2026-10-26', '2026-11-09', '2026-11-23'],
  );
});

test('a late-Sunday start rolls back to its Monday and stays on Mondays across a DST spring-forward', () => {
  const dates = initialIterationDates(new Date(2026, 2, 1, 23, 30));
  assert.deepEqual(dates, ['2026-02-23', '2026-03-09', '2026-03-23']);
  for (const d of dates) assert.equal(dayOf(d), 1);
});

test('a year-end start rolls back to its Monday and continues into the new year', () => {
  assert.deepEqual(
    initialIterationDates(new Date(2026, 11, 31, 23, 0)),
    ['2026-12-28', '2027-01-11', '2027-01-25'],
  );
});

test('a Monday start keeps that Monday', () => {
  assert.equal(initialIterationDates(new Date(2026, 11, 28, 0, 0))[0], '2026-12-28');
});

test('iterations cross a leap-year 29 February on calendar days', () => {
  assert.deepEqual(
    initialIterationDates(new Date(2028, 1, 26)),
    ['2028-02-21', '2028-03-06', '2028-03-20'],
  );
});

test('toISODate zero-pads single-digit months and days', () => {
  assert.equal(toISODate(new Date(2027, 0, 5)), '2027-01-05');
});
