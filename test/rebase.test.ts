import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rebaseEdit } from '../src/rebase.ts';

const base = {
  title: 'Plan',
  people: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }],
  quarter: { engineers: 4, buffers: [] as { id: string; label: string }[] },
};

test('keeps changes from both sides to different parts of the plan', () => {
  const mine = { ...base, title: 'Mine', people: [base.people[0], { id: 'b', name: 'Bob' }] };
  const theirs = { ...base, people: [{ id: 'a', name: 'Anne' }, base.people[1], { id: 'c', name: 'Cy' }], quarter: { ...base.quarter, engineers: 5 } };
  assert.deepEqual(rebaseEdit(base, mine, theirs), {
    title: 'Mine',
    people: [{ id: 'a', name: 'Anne' }, { id: 'b', name: 'Bob' }, { id: 'c', name: 'Cy' }],
    quarter: { engineers: 5, buffers: [] },
  });
});

test('mine wins where both sides changed the same value', () => {
  assert.deepEqual(rebaseEdit(base, { ...base, title: 'Mine' }, { ...base, title: 'Theirs' }).title, 'Mine');
});

test('applies deletions from either side and keeps my reorder', () => {
  const mine = { ...base, people: [base.people[1], base.people[0], { id: 'd', name: 'Di' }] };
  const theirs = { ...base, people: [base.people[0]] };
  assert.deepEqual(rebaseEdit(base, mine, theirs).people, [base.people[0], { id: 'd', name: 'Di' }]);

  const deleted = { ...base, people: [base.people[0]] };
  const added = { ...base, people: [...base.people, { id: 'c', name: 'Cy' }] };
  assert.deepEqual(rebaseEdit(base, deleted, added).people, [base.people[0], { id: 'c', name: 'Cy' }]);
});

test('returns their state when I changed nothing, and mine when they changed nothing', () => {
  const theirs = { ...base, title: 'Theirs' };
  assert.equal(rebaseEdit(base, { ...base }, theirs), theirs);
  const mine = { ...base, title: 'Mine' };
  assert.equal(rebaseEdit(base, mine, { ...base, people: [...base.people] }), mine);
});
