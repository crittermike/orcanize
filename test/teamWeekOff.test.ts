import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markTeamOff, peopleMissingTimeOff } from '../src/teamWeekOff.ts';

const people = [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }];
let n = 0;
const newId = () => `new${++n}`;

test('adds Time off for everyone missing it and keeps other chips', () => {
  const state = {
    people,
    assignments: [
      { id: '1', personId: 'a', weekId: 'w:0', projectId: '__pto__' },
      { id: '2', personId: 'b', weekId: 'w:0', projectId: 'p1' },
      { id: '3', personId: 'c', weekId: 'w:1', projectId: '__pto__' },
    ],
  };
  assert.deepEqual(peopleMissingTimeOff(state, 'w:0'), ['b', 'c']);
  const next = markTeamOff(state, 'w:0', newId);
  assert.equal(next.assignments.length, 5);
  assert.deepEqual(next.assignments.slice(0, 3), state.assignments);
  assert.deepEqual(
    next.assignments.slice(3).map(a => [a.personId, a.weekId, a.projectId]),
    [['b', 'w:0', '__pto__'], ['c', 'w:0', '__pto__']],
  );
  assert.equal(new Set(next.assignments.map(a => a.id)).size, 5);
});

test('returns the same state when everyone already has Time off', () => {
  const state = {
    people: people.slice(0, 2),
    assignments: [
      { id: '1', personId: 'a', weekId: 'w:0', projectId: '__pto__' },
      { id: '2', personId: 'b', weekId: 'w:0', projectId: '__pto__' },
    ],
  };
  assert.deepEqual(peopleMissingTimeOff(state, 'w:0'), []);
  assert.equal(markTeamOff(state, 'w:0', newId), state);
});
