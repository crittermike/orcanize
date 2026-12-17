import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeDateInput, currentWeekId, msUntilNextDay, shiftedDay, startDateTitle, weekdayOf, withIterationStart } from '../src/weeks.ts';

const weeks = [
  { id: 'it0:0', startDate: '2026-10-12' },
  { id: 'it0:1', startDate: '2026-10-19' },
  { id: 'it1:0', startDate: '2026-10-26' },
];

test('currentWeekId picks the week whose seven days include today', () => {
  assert.equal(currentWeekId(weeks, '2026-10-19'), 'it0:1');
  assert.equal(currentWeekId(weeks, '2026-10-25'), 'it0:1');
  assert.equal(currentWeekId(weeks, '2026-10-26'), 'it1:0');
});

test('currentWeekId is null outside the plan and across a month or DST change', () => {
  assert.equal(currentWeekId(weeks, '2026-10-11'), null);
  assert.equal(currentWeekId(weeks, '2026-11-02'), null);
  assert.equal(currentWeekId([{ id: 'w', startDate: '2026-10-30' }], '2026-11-05'), 'w');
});

test('currentWeekId handles years 0001–0099 and the last week of 9999', () => {
  assert.equal(currentWeekId([{ id: 'w', startDate: '9999-12-27' }], '9999-12-29'), 'w');
  assert.equal(currentWeekId([{ id: 'w', startDate: '9999-12-27' }], '9999-12-26'), null);
  assert.equal(currentWeekId([{ id: 'w', startDate: '0050-01-04' }], '0050-03-01'), null);
  assert.equal(currentWeekId([{ id: 'w', startDate: '0050-01-04' }], '0050-01-10'), 'w');
});

test('completeDateInput accepts whole dates and rejects ones still being typed', () => {
  assert.equal(completeDateInput('2027-03-02'), '2027-03-02');
  assert.equal(completeDateInput('1999-12-31'), '1999-12-31');
  for (const partial of ['', '0002-03-02', '0020-03-02', '0202-03-02', '2027-02-30', '2027-3-2']) {
    assert.equal(completeDateInput(partial), null, partial);
  }
});

const iterations = [
  { id: 'a', startDate: '2026-11-30' },
  { id: 'b', startDate: '2026-12-14' },
];

test('withIterationStart returns the same iterations for a day in the current start week', () => {
  for (const day of ['2026-12-14', '2026-12-16', '2026-12-20']) {
    assert.equal(withIterationStart(iterations, 'b', day), iterations, day);
  }
  assert.equal(withIterationStart(iterations, 'b', ''), iterations);
  assert.equal(withIterationStart(iterations, 'missing', '2027-01-06'), iterations);
});

test('withIterationStart leaves a gapped plan alone for a day in the current start week', () => {
  const gapped = [
    { id: 'a', startDate: '2026-12-07' },
    { id: 'b', startDate: '2027-01-04' },
  ];
  assert.equal(withIterationStart(gapped, 'b', '2027-01-06'), gapped);
  assert.equal(withIterationStart(gapped, 'a', '2026-12-13'), gapped);
});

test('withIterationStart leaves iterations alone when one would start after 9999', () => {
  const three = [
    { id: 'a', startDate: '2026-01-05' },
    { id: 'b', startDate: '2026-01-19' },
    { id: 'c', startDate: '2026-02-02' },
  ];
  assert.equal(withIterationStart(three, 'a', '9999-12-20'), three);
  assert.deepEqual(withIterationStart(three, 'c', '9999-12-20'), [
    { id: 'a', startDate: '9999-11-22' },
    { id: 'b', startDate: '9999-12-06' },
    { id: 'c', startDate: '9999-12-20' },
  ]);
});

test('withIterationStart keeps years 0001–0099', () => {
  const early = [
    { id: 'i', startDate: '0001-01-01' },
    { id: 'j', startDate: '0001-01-15' },
  ];
  assert.deepEqual(withIterationStart(early, 'i', '0001-01-08'), [
    { id: 'i', startDate: '0001-01-08' },
    { id: 'j', startDate: '0001-01-22' },
  ]);
  assert.equal(withIterationStart(early, 'j', '0001-01-08'), early);
});

test('withIterationStart moves every iteration when the week changes', () => {
  assert.deepEqual(withIterationStart(iterations, 'b', '2026-12-23'), [
    { id: 'a', startDate: '2026-12-07' },
    { id: 'b', startDate: '2026-12-21' },
  ]);
  assert.deepEqual(withIterationStart(iterations, 'a', '2027-03-28'), [
    { id: 'a', startDate: '2027-03-22' },
    { id: 'b', startDate: '2027-04-05' },
  ]);
});

test('msUntilNextDay counts down to the next local midnight', () => {
  assert.equal(msUntilNextDay(new Date(2026, 11, 14, 0, 0, 0, 0)), 24 * 60 * 60 * 1000);
  assert.equal(msUntilNextDay(new Date(2026, 11, 14, 23, 59, 59, 500)), 500);
  const lateSunday = new Date(2026, 11, 13, 22, 30);
  const monday = new Date(lateSunday.getTime() + msUntilNextDay(lateSunday));
  assert.deepEqual([monday.getDate(), monday.getHours(), monday.getMinutes()], [14, 0, 0]);
});

test('startDateTitle writes the stored day out with its year, across DST and year boundaries', () => {
  assert.equal(startDateTitle('2026-01-05'), 'Set start date (currently Mon, Jan 5, 2026)');
  assert.equal(startDateTitle('2026-03-09'), 'Set start date (currently Mon, Mar 9, 2026)');
  assert.equal(startDateTitle('2026-11-02'), 'Set start date (currently Mon, Nov 2, 2026)');
  assert.equal(startDateTitle('2026-12-28'), 'Set start date (currently Mon, Dec 28, 2026)');
  assert.equal(startDateTitle('bad'), 'Set start date (currently bad)');
  assert.equal(startDateTitle('2026-02-30'), 'Set start date (currently 2026-02-30)');
});

test('shiftedDay moves by calendar days and gives null outside years 0001–9999', () => {
  assert.equal(shiftedDay('2026-12-28', 14), '2027-01-11');
  assert.equal(shiftedDay('0050-01-11', -14), '0049-12-28');
  assert.equal(shiftedDay('9999-12-17', 14), '9999-12-31');
  assert.equal(shiftedDay('9999-12-27', 14), null);
  assert.equal(shiftedDay('0001-01-15', -14), '0001-01-01');
  assert.equal(shiftedDay('0001-01-01', -14), null);
});

test('weekdayOf reads the weekday by calendar day, including leap days and years 0001–9999', () => {
  assert.equal(weekdayOf('2026-12-14'), 1);
  assert.equal(weekdayOf('2026-12-20'), 0);
  assert.equal(weekdayOf('2024-02-29'), 4);
  assert.equal(weekdayOf('0001-01-01'), 1);
  assert.equal(weekdayOf('9999-12-31'), 5);
});
