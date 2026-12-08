import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rebaseEdit, rebasePlan } from '../src/rebase.ts';
import type { PlanState } from '../src/types.ts';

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

test('an item inserted on one side keeps its place next to its neighbors', () => {
  const its = [{ id: 'i1', startDate: '2026-01-05' }, { id: 'i2', startDate: '2026-01-19' }];
  const past = { id: 'i0', startDate: '2025-12-22' };
  const mine = [past, ...its];
  const theirs = [its[0], { ...its[1], goal: 'Ship' }];
  assert.deepEqual(rebaseEdit(its, mine, theirs), [past, its[0], { ...its[1], goal: 'Ship' }]);
  const between = [its[0], { id: 'x', startDate: '2026-01-12' }, its[1]];
  assert.deepEqual(rebaseEdit(its, between, [its[1], its[0]]).map(x => x.id), ['i2', 'i1', 'x']);
});

const plan: PlanState = {
  title: 'Plan',
  people: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }],
  projects: [
    { id: 'p', name: 'P', color: 'blue', driId: 'b', milestones: [{ id: 'm', name: 'M1' }] },
    { id: 'q', name: 'Q', color: 'red', driId: null },
  ],
  iterations: [{ id: 'i1', startDate: '2026-01-05' }, { id: 'i2', startDate: '2026-01-19' }],
  assignments: [],
};

test('rebasePlan drops references the other side removed', () => {
  const mine: PlanState = {
    ...plan,
    title: 'Mine',
    assignments: [
      { id: 'x1', personId: 'b', weekId: 'i1:0', projectId: 'p' },
      { id: 'x2', personId: 'a', weekId: 'i1:0', projectId: 'q' },
      { id: 'x3', personId: 'a', weekId: 'i2:0', projectId: 'p' },
      { id: 'x4', personId: 'a', weekId: 'i1:1', projectId: 'p', milestoneId: 'm' },
      { id: 'x5', personId: 'a', weekId: 'i1:1', projectId: '__pto__' },
    ],
    weekNotes: { 'i2:0': 'note', 'i1:0': 'kept' },
  };
  const theirs: PlanState = {
    ...plan,
    people: [plan.people[0]],
    projects: [{ ...plan.projects[0], milestones: [] }],
    iterations: [plan.iterations[0]],
  };
  const out = rebasePlan(plan, mine, theirs);
  assert.equal(out.title, 'Mine');
  assert.equal(out.projects[0].driId, null);
  assert.deepEqual(out.assignments, [
    { id: 'x4', personId: 'a', weekId: 'i1:1', projectId: 'p' },
    { id: 'x5', personId: 'a', weekId: 'i1:1', projectId: '__pto__' },
  ]);
  assert.deepEqual(out.weekNotes, { 'i1:0': 'kept' });
});

test('rebasePlan keeps one assignment when both sides filled the same slot', () => {
  const slot = { personId: 'a', weekId: 'i1:0', projectId: 'p' };
  const out = rebasePlan(plan, { ...plan, title: 'Mine', assignments: [{ id: 'mine', ...slot }] },
    { ...plan, assignments: [{ id: 'theirs', ...slot }] });
  assert.equal(out.assignments.length, 1);
});
