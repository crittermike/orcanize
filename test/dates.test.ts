import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'America/New_York';
const { initialIterationDates } = await import('../server/dates.js');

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
