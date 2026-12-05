import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentWeekId } from '../src/weeks.ts';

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

test('openWeeks lists current and future weeks with no assignment of any kind', async () => {
  const { openWeeks } = await import('../src/weeks.ts');
  const state = {
    iterations: [{ id: 'a', startDate: '2026-10-05' }, { id: 'b', startDate: '2026-10-19' }],
    assignments: [
      { personId: 'ana', weekId: 'b:0' },
      { personId: 'ana', weekId: 'a:0' },
      { personId: 'bo', weekId: 'b:1' },
    ],
  };
  // Today is in a:1, so a:0 is past; a:1 (current) and b:1 are open.
  assert.deepEqual(openWeeks(state, 'ana', '2026-10-14').map(w => w.id), ['a:1', 'b:1']);
  assert.deepEqual(openWeeks(state, 'ana', '2026-10-14')[1].startDate, '2026-10-26');
  // A sentinel assignment (PTO etc.) is still an assignment.
  const pto = { ...state, assignments: [...state.assignments, { personId: 'ana', weekId: 'b:1', projectId: '__pto__' }] };
  assert.deepEqual(openWeeks(pto, 'ana', '2026-10-14').map(w => w.id), ['a:1']);
  // After the last week ends, nothing is open.
  assert.deepEqual(openWeeks(state, 'bo', '2026-11-02'), []);
});
