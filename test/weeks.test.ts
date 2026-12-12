import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeDateInput, currentWeekId } from '../src/weeks.ts';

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

test('completeDateInput accepts whole dates and rejects ones still being typed', () => {
  assert.equal(completeDateInput('2027-03-02'), '2027-03-02');
  assert.equal(completeDateInput('1999-12-31'), '1999-12-31');
  for (const partial of ['', '0002-03-02', '0020-03-02', '0202-03-02', '2027-02-30', '2027-3-2']) {
    assert.equal(completeDateInput(partial), null, partial);
  }
});
