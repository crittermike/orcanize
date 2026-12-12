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

test("redo after undo restores a teammate's change to the re-added item", () => {
  const added: PlanState = { ...plan, projects: [teammateProject] };
  const entry = recordLocalEdit(startEntry(plan), plan, added);
  const withUrl: PlanState = { ...added, projects: [{ ...teammateProject, url: 'https://example.com' }] };
  const undone = revertEntry(entry, withUrl);
  assert.deepEqual(undone.projects, []);
  // Plan.tsx puts what the undo did on the redo stack.
  const redone = reapplyEntry({ before: undone, after: withUrl }, undone);
  assert.equal(redone.projects[0].url, 'https://example.com');
});

test("undoing the first week note or milestone keeps a teammate's", () => {
  const withProject: PlanState = { ...plan, projects: [teammateProject] };
  const mine: PlanState = {
    ...withProject,
    weekNotes: { 'i1:0': 'mine' },
    projects: [{ ...teammateProject, milestones: [{ id: 'm1', name: 'Mine' }] }],
  };
  const entry = recordLocalEdit(startEntry(withProject), withProject, mine);
  const remote: PlanState = {
    ...mine,
    weekNotes: { ...mine.weekNotes, 'i1:1': 'theirs' },
    projects: [{ ...teammateProject, milestones: [{ id: 'm1', name: 'Mine' }, { id: 'm2', name: 'Theirs' }] }],
  };
  const undone = revertEntry(entry, remote);
  assert.deepEqual(undone.weekNotes, { 'i1:1': 'theirs' });
  assert.deepEqual(undone.projects[0].milestones?.map(m => m.id), ['m2']);
  assert.deepEqual(revertEntry(entry, mine), withProject);
});

test("collaborators' conflicting edits win while recording and on undo", () => {
  let entry = recordLocalEdit(startEntry(plan), plan, { ...plan, title: 'P' });
  entry = recordLocalEdit(entry, { ...entry.after, title: 'X' }, { ...plan, title: 'Xl' });
  assert.equal(entry.before.title, 'X');

  const withProject: PlanState = { ...plan, projects: [teammateProject] };
  const renamed: PlanState = { ...plan, projects: [{ ...teammateProject, name: 'Renamed' }] };
  const rename = recordLocalEdit(startEntry(withProject), withProject, renamed);
  assert.deepEqual(revertEntry(rename, { ...renamed, projects: [] }).projects, []);
  const theirName: PlanState = { ...plan, projects: [{ ...teammateProject, name: 'Theirs' }] };
  assert.equal(revertEntry(rename, theirName).projects[0].name, 'Theirs');
});
