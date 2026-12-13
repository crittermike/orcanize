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

const order = (s: PlanState) => s.people.map(p => p.id).join('');

test("undoing a reorder keeps a teammate's later reorder", () => {
  const abc: PlanState = { ...plan, people: ['A', 'B', 'C'].map(id => ({ id, name: id })) };
  const pick = (ids: string) => ({ ...abc, people: [...ids].map(id => ({ id, name: id })) });
  const entry = recordLocalEdit(startEntry(abc), abc, pick('BAC'));
  const undone = revertEntry(entry, pick('BCA'));
  assert.equal(order(undone), 'BCA');
  assert.equal(order(reapplyEntry(entry, undone)), 'BCA');
});

test('undoing the first buffer on a plan without quarter settings keeps a teammate\'s buffer', () => {
  const quarter = { engineers: 5, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4 };
  const withA: PlanState = { ...plan, quarter: { ...quarter, buffers: [{ id: 'a', label: 'A', pct: 5 }] } };
  const entry = recordLocalEdit(startEntry(plan), plan, withA);
  const remote: PlanState = { ...withA, quarter: { ...quarter, buffers: [...withA.quarter!.buffers, { id: 'b', label: 'B', pct: 5 }] } };
  assert.deepEqual(revertEntry(entry, remote).quarter?.buffers.map(b => b.id), ['b']);
  assert.equal(revertEntry(entry, withA).quarter, undefined);
});

test("undoing a project reorder keeps a teammate's later reorder, with unique ranks", () => {
  const ranked = (ranks: Record<string, number>): PlanState => ({
    ...plan,
    projects: ['A', 'C', 'B'].map(id => ({ id, name: id, color: 'blue', priority: ranks[id] })),
  });
  const rank = (s: PlanState) =>
    [...s.projects].sort((x, y) => x.priority! - y.priority!).map(p => `${p.id}${p.priority}`).join(' ');
  const start = ranked({ A: 1, B: 2, C: 3 });
  const entry = recordLocalEdit(startEntry(start), start, ranked({ B: 1, A: 2, C: 3 }));
  const undone = revertEntry(entry, ranked({ B: 1, C: 2, A: 3 }));
  assert.equal(rank(undone), 'B1 C2 A3');
  assert.equal(rank(reapplyEntry(entry, undone)), 'B1 C2 A3');
});

test("undoing a removal keeps a teammate's assignment in the same slot, and undoing the add leaves it", () => {
  const withProject: PlanState = { ...plan, projects: [teammateProject] };
  const slot = { personId: 'a', weekId: 'i1:0', projectId: 'p' };
  const withA: PlanState = { ...withProject, assignments: [{ id: 'A', ...slot }] };
  const addEntry = recordLocalEdit(startEntry(withProject), withProject, withA);
  const removeEntry = recordLocalEdit(startEntry(withA), withA, withProject);
  const remote: PlanState = { ...withProject, assignments: [{ id: 'B', ...slot }] };
  const undoneRemove = revertEntry(removeEntry, remote);
  assert.deepEqual(undoneRemove.assignments.map(a => a.id), ['B']);
  assert.deepEqual(revertEntry(addEntry, undoneRemove).assignments.map(a => a.id), ['B']);
});

test("undoing a project add keeps a teammate's appended project last", () => {
  const unranked: PlanState = {
    ...plan,
    projects: ['A', 'B'].map(id => ({ id, name: id, color: 'blue' })),
  };
  const added: PlanState = {
    ...plan,
    projects: [...['A', 'B', 'C'].map((id, i) => ({ id, name: id, color: 'blue', priority: i + 1 }))],
  };
  const entry = recordLocalEdit(startEntry(unranked), unranked, added);
  const remote: PlanState = { ...added, projects: [...added.projects, { id: 'D', name: 'D', color: 'blue', priority: 4 }] };
  const undone = revertEntry(entry, remote);
  const rank = [...undone.projects].sort((x, y) => (x.priority ?? 99) - (y.priority ?? 99)).map(p => `${p.id}${p.priority}`);
  assert.deepEqual(rank, ['A1', 'B2', 'D3']);
});

test("undoing a move keeps a teammate's assignment in the vacated slot, whichever comes first", () => {
  const withProject: PlanState = { ...plan, projects: [teammateProject] };
  const at = (id: string, weekId: string) => ({ id, personId: 'a', weekId, projectId: 'p' });
  const before: PlanState = { ...withProject, assignments: [at('A', 'i1:0')] };
  const moved: PlanState = { ...withProject, assignments: [at('A', 'i1:1')] };
  const entry = recordLocalEdit(startEntry(before), before, moved);
  const slots = (s: PlanState) => s.assignments.map(a => `${a.id}@${a.weekId}`).sort();
  for (const assignments of [[at('A', 'i1:1'), at('B', 'i1:0')], [at('B', 'i1:0'), at('A', 'i1:1')]]) {
    const undone = revertEntry(entry, { ...withProject, assignments });
    assert.deepEqual(slots(undone), ['A@i1:1', 'B@i1:0']);
  }
});

test("undoing a removal keeps a teammate's assignment where their milestone removal merges the slots", () => {
  const withMilestone: PlanState = {
    ...plan,
    projects: [{ ...teammateProject, milestones: [{ id: 'm', name: 'M1' }] }],
  };
  const slot = { personId: 'a', weekId: 'i1:0', projectId: 'p' };
  const withA: PlanState = { ...withMilestone, assignments: [{ id: 'A', ...slot, milestoneId: 'm' }] };
  const entry = recordLocalEdit(startEntry(withA), withA, withMilestone);
  const remote: PlanState = {
    ...withMilestone,
    projects: [{ ...teammateProject, milestones: [] }],
    assignments: [{ id: 'B', ...slot }],
  };
  const undone = revertEntry(entry, remote);
  assert.deepEqual(undone.assignments, [{ id: 'B', ...slot }]);
});
