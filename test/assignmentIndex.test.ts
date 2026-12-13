import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellAssignments, indexAssignments, personAssignments } from '../src/assignmentIndex.ts';
import type { Assignment } from '../src/types.ts';

const a = (id: string, personId: string, weekId: string, projectId = 'p1'): Assignment =>
  ({ id, personId, weekId, projectId });

test('indexAssignments groups by cell and by person, keeping array order', () => {
  const list = [
    a('1', 'ann', 'it1:0', 'p2'),
    a('2', 'bob', 'it1:0'),
    a('3', 'ann', 'it1:0', 'p1'),
    a('4', 'ann', 'it1:1'),
  ];
  const index = indexAssignments(list);
  assert.deepEqual(cellAssignments(index, 'ann', 'it1:0').map(x => x.id), ['1', '3']);
  assert.deepEqual(cellAssignments(index, 'bob', 'it1:0').map(x => x.id), ['2']);
  assert.deepEqual(personAssignments(index, 'ann').map(x => x.id), ['1', '3', '4']);
  assert.deepEqual(cellAssignments(index, 'bob', 'it1:1'), []);
  assert.deepEqual(personAssignments(index, 'cat'), []);
});

test('cell keys do not collide when ids contain separators', () => {
  const index = indexAssignments([a('1', 'x:y', 'z'), a('2', 'x', 'y:z')]);
  assert.deepEqual(cellAssignments(index, 'x:y', 'z').map(x => x.id), ['1']);
  assert.deepEqual(cellAssignments(index, 'x', 'y:z').map(x => x.id), ['2']);
});
