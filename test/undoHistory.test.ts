import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reapplyEntry, recordLocalEdit, revertEntry, startEntry } from '../src/undoHistory.ts';
import type { PlanState } from '../src/types.ts';

const plan: PlanState = {
  title: 'Plan',
  people: [{ id: 'a', name: 'Ann' }],
  projects: [],
  iterations: [{ id: 'i1', startDate: '2026-01-05' }],
  assignments: [],
};
const teammateProject = { id: 'p', name: 'Teammate project', color: 'blue' };

test("undo and redo keep a collaborator's edit made after the checkpoint", () => {
  const added: PlanState = { ...plan, people: [...plan.people, { id: 'b', name: 'Bo' }] };
  const entry = recordLocalEdit(startEntry(plan), plan, added);
  const remote: PlanState = { ...added, projects: [teammateProject] };

  const undone = revertEntry(entry, remote);
  assert.deepEqual(undone.people, plan.people);
  assert.deepEqual(undone.projects.map(p => p.name), ['Teammate project']);

  const redone = reapplyEntry(entry, undone);
  assert.deepEqual(redone.people, added.people);
  assert.deepEqual(redone.projects.map(p => p.name), ['Teammate project']);
});

test('undo with no remote edits restores the previous plan', () => {
  const renamed: PlanState = { ...plan, title: 'Renamed' };
  const entry = recordLocalEdit(startEntry(plan), plan, renamed);
  assert.deepEqual(revertEntry(entry, renamed), plan);
});

test('remote edits arriving mid-edit (between keystrokes) are not undone', () => {
  let entry = recordLocalEdit(startEntry(plan), plan, { ...plan, title: 'P' });
  const remote: PlanState = { ...entry.after, projects: [teammateProject] };
  entry = recordLocalEdit(entry, remote, { ...remote, title: 'Pl' });
  // A repeated updater call with the same previous state (StrictMode) changes nothing.
  entry = recordLocalEdit(entry, remote, { ...remote, title: 'Pl' });
  const undone = revertEntry(entry, entry.after);
  assert.equal(undone.title, 'Plan');
  assert.deepEqual(undone.projects.map(p => p.name), ['Teammate project']);
});

test("undoing a removal restores the person and drops assignments to a project removed since", () => {
  const withWork: PlanState = {
    ...plan,
    projects: [teammateProject],
    assignments: [{ id: 'x', personId: 'a', weekId: 'i1:0', projectId: 'p' }],
  };
  const removed: PlanState = { ...withWork, people: [], assignments: [] };
  const entry = recordLocalEdit(startEntry(withWork), withWork, removed);
  const undone = revertEntry(entry, { ...removed, projects: [] });
  assert.deepEqual(undone.people, plan.people);
  assert.deepEqual(undone.assignments, []);
});
