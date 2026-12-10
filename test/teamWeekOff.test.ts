import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markTeamOff, peopleWithoutTimeOff } from '../src/teamWeekOff.ts';

const ids = () => { let n = 0; return () => `new${++n}`; };

const state = {
  title: 'Plan',
  people: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
  assignments: [
    { id: '1', personId: 'a', weekId: 'it1:0', projectId: '__pto__' },
    { id: '2', personId: 'b', weekId: 'it1:0', projectId: 'proj' },
    { id: '3', personId: 'c', weekId: 'it1:0', projectId: '__fr__' },
    { id: '4', personId: 'c', weekId: 'it1:1', projectId: '__pto__' },
  ],
};

test('adds Time off only for people without it that week and keeps other chips', () => {
  const next = markTeamOff(state, 'it1:0', ids());
  assert.deepEqual(next.assignments, [
    ...state.assignments,
    { id: 'new1', personId: 'b', weekId: 'it1:0', projectId: '__pto__' },
    { id: 'new2', personId: 'c', weekId: 'it1:0', projectId: '__pto__' },
  ]);
  assert.equal(next.title, 'Plan');
});

test('Time off in another week does not count', () => {
  assert.deepEqual(peopleWithoutTimeOff(state, 'it1:1'), ['a', 'b']);
});

test('returns the same state when everyone already has Time off', () => {
  const full = markTeamOff(state, 'it1:0', ids());
  assert.deepEqual(peopleWithoutTimeOff(full, 'it1:0'), []);
  assert.equal(markTeamOff(full, 'it1:0', ids()), full);
});
