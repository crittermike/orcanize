import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withPersonMoved, withProjectMovedToIndex } from '../src/reorder.ts';
import type { PlanState } from '../src/types.ts';

const plan: PlanState = {
  title: 'Q',
  people: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }],
  projects: [
    { id: 'p1', name: 'Alpha', color: '#000', driId: null, priority: 1 },
    { id: 'p2', name: 'Beta', color: '#000', driId: null, priority: 2 },
    { id: 'p3', name: 'Gone', color: '#000', driId: null, priority: 3, descoped: true },
  ],
  iterations: [],
  assignments: [],
};

test('withPersonMoved swaps a person with the neighbor', () => {
  assert.deepEqual(withPersonMoved(plan, 'a', 1).people.map(p => p.id), ['b', 'a']);
});

test('withPersonMoved returns the same state for a no-op move', () => {
  assert.equal(withPersonMoved(plan, 'a', -1), plan);
  assert.equal(withPersonMoved(plan, 'b', 1), plan);
  assert.equal(withPersonMoved(plan, 'missing', 1), plan);
});

test('withProjectMovedToIndex reorders active projects and renumbers priorities', () => {
  const next = withProjectMovedToIndex(plan, 'p2', 0);
  assert.deepEqual(next.projects.map(p => [p.id, p.priority]), [['p1', 2], ['p2', 1], ['p3', 3]]);
});

test('withProjectMovedToIndex returns the same state for a no-op move', () => {
  assert.equal(withProjectMovedToIndex(plan, 'p1', 0), plan);
  assert.equal(withProjectMovedToIndex(plan, 'p2', 5), plan);
  assert.equal(withProjectMovedToIndex(plan, 'p3', 0), plan);
  assert.equal(withProjectMovedToIndex(plan, 'missing', 0), plan);
});
