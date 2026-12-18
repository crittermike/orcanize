import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveCapacity } from '../src/capacityShared.ts';
import { exportPlanMarkdown } from '../src/exportMarkdown.ts';
import { migrateState } from '../src/migrate.ts';
import { COLORS } from '../src/palette.ts';
import { nextQuarterName } from '../src/nextQuarter.ts';

const base = (over: Record<string, unknown> = {}) => ({
  title: 'T', people: [], projects: [], iterations: [], assignments: [], ...over,
});

test('converts legacy estimatedWeeks to estimateEM', () => {
  const s = migrateState(base({ projects: [{ id: 'p', estimatedWeeks: 8 }] }));
  assert.equal(s.projects[0].estimateEM, 2);
});

test('keeps an existing estimateEM over estimatedWeeks', () => {
  const s = migrateState(base({ projects: [{ id: 'p', estimateEM: 5, estimatedWeeks: 8 }] }));
  assert.equal(s.projects[0].estimateEM, 5);
});

test('drops a project releaseDate that is not a YYYY-MM-DD string', () => {
  const s = migrateState(base({ projects: [
    { id: 'a', releaseDate: 20260110 },
    { id: 'b', releaseDate: 'next week' },
    { id: 'c', releaseDate: { y: 2026 } },
  ] }));
  assert.deepEqual(s.projects.map(p => p.releaseDate), [undefined, undefined, undefined]);
});

test('drops an estimateEM that is not a finite number', () => {
  const s = migrateState(base({ projects: [
    { id: 'a', estimateEM: '5' },
    { id: 'b', estimateEM: 2 },
    { id: 'c', estimateEM: Infinity },
    { id: 'd', estimateEM: null, estimatedWeeks: 4 },
  ] }));
  assert.deepEqual(s.projects.map(p => p.estimateEM), [undefined, 2, undefined, 1]);
  assert.equal(deriveCapacity(s).demandEM, 3);
});

test('drops a negative estimate so it cannot cancel other projects\' demand', () => {
  const s = migrateState(base({ projects: [
    { id: 'a', estimateEM: 3 },
    { id: 'b', estimateEM: -3 },
    { id: 'c', estimatedWeeks: -8 },
    { id: 'd', estimateEM: 0 },
  ] }));
  assert.deepEqual(s.projects.map(p => p.estimateEM), [3, undefined, undefined, 0]);
  assert.equal(deriveCapacity(s).demandEM, 3);
});

test('consumes estimatedWeeks so a dropped estimate stays dropped after a save and reload', () => {
  const once = migrateState(base({ projects: [{ id: 'p', estimateEM: '5', estimatedWeeks: 8 }] }));
  assert.equal(once.projects[0].estimateEM, undefined);
  assert.equal('estimatedWeeks' in once.projects[0], false);
  const reloaded = migrateState(JSON.parse(JSON.stringify(once)));
  assert.equal(reloaded.projects[0].estimateEM, undefined);
});

test('drops a project releaseDate that is not a real calendar day', () => {
  const dates = ['2026-02-30', '2026-13-45', '2026-00-10', '2028-02-29', '2026-03-02'];
  const s = migrateState(base({ projects: dates.map((releaseDate, i) => ({ id: `p${i}`, releaseDate })) }));
  assert.deepEqual(s.projects.map(p => p.releaseDate), [undefined, undefined, undefined, '2028-02-29', '2026-03-02']);
});

test('clears an empty releaseDate and keeps a valid one', () => {
  const s = migrateState(base({ projects: [{ id: 'a', releaseDate: '' }, { id: 'b', releaseDate: '2026-03-02' }] }));
  assert.equal(s.projects[0].releaseDate, undefined);
  assert.equal(s.projects[1].releaseDate, '2026-03-02');
});

test('drops malformed milestones', () => {
  const s = migrateState(base({
    projects: [{ id: 'p', milestones: [null, { name: 'no id' }, { id: 'm1', name: 'M1' }, { id: 'm1', name: 'dup' }] }],
  }));
  assert.deepEqual(s.projects[0].milestones, [{ id: 'm1', name: 'M1', releaseDate: undefined, url: undefined }]);
});

test('clears a milestoneId that does not belong to its project but keeps the assignment', () => {
  const s = migrateState(base({
    people: [{ id: 'x', name: 'X' }],
    projects: [{ id: 'p', milestones: [{ id: 'm1', name: 'M1' }] }, { id: 'q' }],
    iterations: [{ id: 'i', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a1', personId: 'x', weekId: 'i:0', projectId: 'p', milestoneId: 'm1' },
      { id: 'a2', personId: 'x', weekId: 'i:1', projectId: 'q', milestoneId: 'm1' },
    ],
  }));
  assert.equal(s.assignments.length, 2);
  assert.equal(s.assignments[0].milestoneId, 'm1');
  assert.equal(s.assignments[1].milestoneId, undefined);
  assert.equal(s.assignments[1].projectId, 'q');
});

test('drops duplicate same-slot assignments, including sentinels, keeping the first', () => {
  const s = migrateState(base({
    people: [{ id: 'x', name: 'X' }],
    projects: [{ id: 'p' }],
    iterations: [{ id: 'i', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a1', personId: 'x', weekId: 'i:0', projectId: '__fr__' },
      { id: 'a2', personId: 'x', weekId: 'i:0', projectId: '__fr__' },
      { id: 'a3', personId: 'x', weekId: 'i:1', projectId: 'p' },
      { id: 'a4', personId: 'x', weekId: 'i:1', projectId: 'p' },
    ],
  }));
  assert.deepEqual(s.assignments.map(a => a.id), ['a1', 'a3']);
  assert.equal(deriveCapacity(s).frWeeksInPlan, 1);
});

test('keeps only the first person, project and iteration with each id', () => {
  const s = migrateState(base({
    people: [{ id: 'a', name: 'A' }, { id: 'a', name: 'A2' }],
    projects: [
      { id: 'p', name: 'P', color: '#fff', estimateEM: 2 },
      { id: 'p', name: 'P copy', color: '#fff', estimateEM: 3 },
    ],
    iterations: [
      { id: 'bad', startDate: 'nope' },
      { id: 'i', startDate: '2026-01-05' },
      { id: 'bad', startDate: '2026-02-02' },
      { id: 'i', startDate: '2026-01-19' },
    ],
  }));
  assert.deepEqual(s.people.map(p => p.name), ['A']);
  assert.deepEqual(s.projects.map(p => p.name), ['P']);
  assert.deepEqual(s.iterations.map(it => [it.id, it.startDate]), [['i', '2026-01-05'], ['bad', '2026-02-02']]);
  assert.equal(deriveCapacity(s).demandEM, 2);
});

test('keeps only the first valid assignment with each id, even in another cell', () => {
  const s = migrateState(base({
    people: [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }],
    projects: [{ id: 'p', name: 'P', color: '#fff' }],
    iterations: [{ id: 'i', startDate: '2026-01-05' }],
    assignments: [
      { id: 'b', personId: 'gone', weekId: 'i:0', projectId: 'p' },
      { id: 'a', personId: 'x', weekId: 'i:0', projectId: 'p' },
      { id: 'a', personId: 'x', weekId: 'i:1', projectId: 'p' },
      { id: 'a', personId: 'y', weekId: 'i:0', projectId: '__pto__' },
      { id: 'b', personId: 'y', weekId: 'i:1', projectId: 'p' },
    ],
  }));
  assert.deepEqual(s.assignments.map(a => [a.id, a.personId, a.weekId]), [['a', 'x', 'i:0'], ['b', 'y', 'i:1']]);
});

test('a dropped repeated assignment id does not take the slot of a later chip', () => {
  const s = migrateState(base({
    people: [{ id: 'x', name: 'X' }],
    projects: [{ id: 'p', name: 'P', color: '#fff', milestones: [{ id: 'm', name: 'M' }] }],
    iterations: [{ id: 'i', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a', personId: 'x', weekId: 'i:0', projectId: 'p' },
      { id: 'b', personId: 'x', weekId: 'i:0', projectId: 'p' },
      { id: 'b', personId: 'x', weekId: 'i:1', projectId: 'p' },
      { id: 'c', personId: 'x', weekId: 'i:1', projectId: 'p', milestoneId: 'm' },
      { id: 'c', personId: 'x', weekId: 'i:1', projectId: 'p', milestoneId: 'gone' },
      { id: 'd', personId: 'x', weekId: 'i:1', projectId: 'p', milestoneId: 'm' },
    ],
  }));
  assert.deepEqual(s.assignments.map(a => [a.id, a.weekId, a.milestoneId]),
    [['a', 'i:0', undefined], ['b', 'i:1', undefined], ['c', 'i:1', 'm']]);
});

test('returns the same people and iterations arrays when no ids repeat', () => {
  const people = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const iterations = [{ id: 'i', startDate: '2026-01-05' }, { id: 'j', startDate: '2026-01-19' }];
  const s = migrateState(base({ people, iterations }));
  assert.equal(s.people, people);
  assert.equal(s.iterations, iterations);
});

test('keeps an unchanged project with milestones, and replaces only the project that needed a fix', () => {
  const kept = { id: 'p', name: 'P', color: '#fff', milestones: [{ id: 'm', name: 'M', releaseDate: '2026-02-02' }] };
  const fixed = { id: 'q', name: 'Q', color: '#fff', estimateEM: -1 };
  const s = migrateState(base({ projects: [kept, fixed] }));
  assert.equal(s.projects[0], kept);
  assert.notEqual(s.projects[1], fixed);
  assert.equal(s.projects[1].estimateEM, undefined);
});

test('drops projects whose id is a sentinel but keeps their sentinel assignments', () => {
  const s = migrateState(base({
    people: [{ id: 'p1', name: 'A' }],
    projects: [
      { id: '__pto__', name: 'Fake', color: '#fde68a', estimateEM: 2 },
      { id: '__fr__', name: 'Fake FR' },
      { id: '__unavailable__', name: 'Fake N/A' },
      { id: 'real', name: 'Real', color: '#fff', estimateEM: 1 },
    ],
    iterations: [{ id: 'it1', startDate: '2026-01-05' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'it1:0', projectId: '__pto__' }],
  }));
  assert.deepEqual(s.projects.map(p => p.id), ['real']);
  assert.deepEqual(s.assignments.map(a => a.id), ['a1']);
  assert.equal(deriveCapacity(s).demandEM, 1);
});

test('keeps an unaffected plan\'s projects and assignments', () => {
  const projects = [{ id: 'p', name: 'P', color: '#fff', estimateEM: 1 }];
  const assignments = [{ id: 'a', personId: 'u', weekId: 'i:0', projectId: 'p' }, { id: 'b', personId: 'u', weekId: 'i:1', projectId: '__pto__' }];
  const s = migrateState(base({ people: [{ id: 'u', name: 'U' }], projects, iterations: [{ id: 'i', startDate: '2026-01-05' }], assignments }));
  assert.equal(s.projects, projects);
  assert.equal(s.assignments, assignments);
});

test('keeps a project assignment with and without a milestone in one cell, and the same assignments array', () => {
  const assignments = [
    { id: 'a1', personId: 'x', weekId: 'i:0', projectId: 'p' },
    { id: 'a2', personId: 'x', weekId: 'i:0', projectId: 'p', milestoneId: 'm1' },
  ];
  const s = migrateState(base({
    people: [{ id: 'x', name: 'X' }],
    projects: [{ id: 'p', milestones: [{ id: 'm1', name: 'M1' }] }],
    iterations: [{ id: 'i', startDate: '2026-01-05' }],
    assignments,
  }));
  assert.equal(s.assignments, assignments);
});

test('tolerates null projects and non-object input', () => {
  assert.equal(migrateState(null), null);
  const s = migrateState(base({ people: [{ id: 'x', name: 'X' }], projects: [null, { id: 'p' }], iterations: [{ id: 'i', startDate: '2026-01-05' }], assignments: [{ id: 'a', personId: 'x', weekId: 'i:0', projectId: 'p' }] }));
  assert.deepEqual(s.projects.map(p => p.id), ['p']);
  assert.equal(s.assignments.length, 1);
});

test('drops null and id-less people, projects, iterations and assignments', () => {
  const s = migrateState(base({
    people: [null, 'x', { name: 'No id' }, { id: 'p1' }],
    projects: [null, [], { id: 5, name: 'Bad' }, { id: 'x', name: 'X' }],
    iterations: [null, 3, { startDate: '2026-01-05' }, { id: 'i', startDate: '2026-01-05' }],
    assignments: [{ id: 'a' }, null, { id: 'b', personId: 'p1', weekId: 'i:0', projectId: 'x' }],
  }));
  assert.deepEqual(s.people, [{ id: 'p1', name: '' }]);
  assert.deepEqual(s.projects.map(p => [p.id, p.name]), [['x', 'X']]);
  assert.deepEqual(s.iterations, [{ id: 'i', startDate: '2026-01-05' }]);
  assert.deepEqual(s.assignments.map(a => a.id), ['b']);
});

test('a null assignment no longer throws', () => {
  assert.deepEqual(migrateState(base({ assignments: [null] })).assignments, []);
  const s = migrateState(base({ people: [{ id: 'u', name: 'U' }], projects: [{ id: 'p', name: 'P', color: '#fff' }], iterations: [{ id: 'i', startDate: '2026-01-05' }], assignments: [null, { id: 'a', personId: 'u', weekId: 'i:0', projectId: 'p', milestoneId: 'gone' }] }));
  assert.deepEqual(s.assignments, [{ id: 'a', personId: 'u', weekId: 'i:0', projectId: 'p' }]);
});

test('gives nameless people and projects an empty name and colorless projects a palette color', () => {
  const s = migrateState(base({
    people: [{ id: 'u', name: 7 }],
    projects: [{ id: 'p' }, { id: 'q', name: 'Q', color: '#123456' }],
  }));
  assert.equal(s.people[0].name, '');
  assert.equal(s.projects[0].name, '');
  assert.equal(s.projects[0].color, COLORS[0]);
  assert.equal(s.projects[1].name, 'Q');
  assert.equal(s.projects[1].color, '#123456');
});

test('keeps a plan the server accepts unchanged', () => {
  const people = [{ id: 'u', name: 'U' }];
  const assignments = [{ id: 'a', personId: 'u', weekId: 'i:0', projectId: 'p' }];
  const projects = [{ id: 'p', name: 'P', color: '#fff' }];
  const s = migrateState(base({ people, projects, assignments, iterations: [{ id: 'i', startDate: '2026-01-05' }] }));
  assert.equal(s.people, people);
  assert.equal(s.assignments, assignments);
  assert.equal(s.projects[0].name, 'P');
  assert.equal(s.projects[0].color, '#fff');
});

test('passes other top-level fields through unchanged', () => {
  const people = [{ id: 'x', name: 'X' }];
  const quarter = { engineers: 3, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [] };
  const weekNotes = { 'i:0': 'note' };
  const s = migrateState(base({ title: 'Plan', people, quarter, weekNotes, iterations: [{ id: 'i', startDate: '2026-01-05' }] }));
  assert.equal(s.title, 'Plan');
  assert.equal(s.people, people);
  assert.equal(s.quarter, quarter);
  assert.equal(s.weekNotes, weekNotes);
});

test('caps an over-long title at the server plan-name length', () => {
  const long = 'x'.repeat(250);
  assert.equal(migrateState(base({ title: long })).title, long.slice(0, 200));
  assert.equal(migrateState(base({ title: 'Short' })).title, 'Short');
});

test('caps an over-long title without cutting an emoji in half', () => {
  assert.equal(migrateState(base({ title: 'a'.repeat(199) + '😀' })).title, 'a'.repeat(199));
  assert.equal(migrateState(base({ title: 'a'.repeat(198) + '😀b' })).title, 'a'.repeat(198) + '😀');
});

test('replaces a title that is not a string with an empty one', () => {
  const s = migrateState(base({ title: 5 }));
  assert.equal(s.title, '');
  assert.equal(nextQuarterName(s.title), 'Untitled plan (next)');
  assert.match(exportPlanMarkdown(s, deriveCapacity(s), [], []), /^# Untitled plan/);
});

test('drops week notes whose iteration no longer exists', () => {
  const s = migrateState(base({
    iterations: [{ id: 'a', startDate: '2026-01-05' }],
    weekNotes: { 'a:0': 'keep', 'a:1': 'keep too', 'gone:0': 'orphan', 'gone:1': 'orphan' },
  }));
  assert.deepEqual(s.weekNotes, { 'a:0': 'keep', 'a:1': 'keep too' });
});

test('drops assignments and week notes whose week suffix is not :0 or :1', () => {
  const s = migrateState(base({
    people: [{ id: 'p', name: 'P' }],
    projects: [{ id: 'x', name: 'X', color: COLORS[0], driId: null }],
    iterations: [{ id: 'it1', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a', personId: 'p', weekId: 'it1:7', projectId: 'x' },
      { id: 'b', personId: 'p', weekId: 'it1:', projectId: 'x' },
      { id: 'c', personId: 'p', weekId: 'it1:1', projectId: 'x' },
    ],
    weekNotes: { 'it1:9': 'hidden', 'it1:0': 'keep' },
  }));
  assert.deepEqual(s.assignments.map(a => a.id), ['c']);
  assert.deepEqual(s.weekNotes, { 'it1:0': 'keep' });
  assert.deepEqual(deriveCapacity(s).plannedByProject, { x: 1 });
});

test('clears a driId that names no person and keeps one that does', () => {
  const s = migrateState(base({
    people: [{ id: 'x', name: 'X' }],
    projects: [{ id: 'a', driId: 'gone' }, { id: 'b', driId: 'x' }],
  }));
  assert.equal(s.projects[0].driId, null);
  assert.equal(s.projects[1].driId, 'x');
});

test('drops week notes that are not strings and resets a non-object notes value', () => {
  const s = migrateState(base({
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    weekNotes: { 'i1:0': 5, 'i1:1': 'keep' },
  }));
  assert.deepEqual(s.weekNotes, { 'i1:1': 'keep' });
  for (const weekNotes of [null, 5, []]) assert.deepEqual(migrateState(base({ weekNotes })).weekNotes, {});
  assert.equal(migrateState(base()).weekNotes, undefined);
  const notes = { 'i1:0': 'a' };
  assert.equal(migrateState(base({ iterations: [{ id: 'i1', startDate: '2026-01-05' }], weekNotes: notes })).weekNotes, notes);
});

test('repairs a quarter so it has every number and only valid buffers', () => {
  assert.deepEqual(migrateState(base({ quarter: { engineers: 5 } })).quarter,
    { engineers: 5, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] });
  const buffer = { id: 'b', label: 'L', pct: 10 };
  const quarter = { engineers: 3, weeksInQuarter: 12, firstResponderWeeks: 1, weeksPerEM: 4 };
  const s = migrateState(base({ quarter: { ...quarter, engineers: 'x', buffers: [
    null, 'x', buffer, { id: 'c', label: 5, pct: 10 }, { id: 'd', label: 'D' }, { id: 'e', label: 'E', pct: 5, note: 7 },
  ] } }));
  assert.deepEqual(s.quarter, { ...quarter, engineers: 5, buffers: [buffer, { id: 'e', label: 'E', pct: 5 }] });
  assert.equal(s.quarter!.buffers[0], buffer);
  const valid = { ...quarter, buffers: [{ ...buffer, note: 'n' }] };
  assert.equal(migrateState(base({ quarter: valid })).quarter, valid);
  for (const bad of [null, 5, []]) assert.ok(!('quarter' in migrateState(base({ quarter: bad }))));
  assert.equal(migrateState(base()).quarter, undefined);
});

test('keeps only the first quarter buffer with each id', () => {
  const pto = { id: 'b1', label: 'PTO', pct: 10 };
  const quarter = { engineers: 4, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: 4 };
  const s = migrateState(base({ quarter: { ...quarter, buffers: [pto, { id: 'b1', label: 'Oncall', pct: 15 }] } }));
  assert.deepEqual(s.quarter!.buffers, [pto]);
  assert.equal(deriveCapacity(s).bufferPctSum, 10);
  const unique = { ...quarter, buffers: [pto, { id: 'b2', label: 'Oncall', pct: 15 }] };
  assert.equal(migrateState(base({ quarter: unique })).quarter, unique);
});

test('clamps out-of-range quarter numbers and buffer percentages', () => {
  const s = migrateState(base({ quarter: { engineers: -5, weeksInQuarter: -1, firstResponderWeeks: -3, weeksPerEM: 4, buffers: [
    { id: 'b', label: 'Oncall', pct: 150 }, { id: 'c', label: 'Neg', pct: -20, note: 7 }, { id: 'd', label: 'Ok', pct: 10 },
  ] } }));
  assert.deepEqual(s.quarter, { engineers: 0, weeksInQuarter: 0, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [
    { id: 'b', label: 'Oncall', pct: 100 }, { id: 'c', label: 'Neg', pct: 0 }, { id: 'd', label: 'Ok', pct: 10 },
  ] });
  const md = exportPlanMarkdown(s, deriveCapacity(s), [], []);
  assert.match(md, /- Engineers: 0\n/);
  assert.match(md, /- Oncall: 100%\n  - Neg: 0%\n/);
  assert.doesNotMatch(md, /-\d/);
  const valid = { engineers: 0, weeksInQuarter: 0, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [{ id: 'b', label: 'L', pct: 100 }] };
  assert.equal(migrateState(base({ quarter: valid })).quarter, valid);
});

test('drops a quarter engineersNote that is not a string', () => {
  const quarter = { engineers: 3, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] };
  for (const bad of [5, null, { a: 1 }]) {
    assert.deepEqual(migrateState(base({ quarter: { ...quarter, engineersNote: bad } })).quarter, quarter);
  }
  const s = migrateState(base({ quarter: { ...quarter, engineersNote: 5 } }));
  assert.doesNotThrow(() => exportPlanMarkdown(s, deriveCapacity(s), [], []));
  const valid = { ...quarter, engineersNote: 'Sofia ramps up' };
  assert.equal(migrateState(base({ quarter: valid })).quarter, valid);
});

test('drops a project url or notes and an iteration goal that are not strings', () => {
  const s = migrateState(base({
    projects: [
      { id: 'a', url: 123, notes: {} },
      { id: 'b', url: 'https://example.com', notes: 'keep' },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05', goal: {} }, { id: 'i2', startDate: '2026-01-19', goal: 'Ship' }],
  }));
  assert.equal('url' in s.projects[0], false);
  assert.equal('notes' in s.projects[0], false);
  assert.equal(s.projects[1].url, 'https://example.com');
  assert.equal(s.projects[1].notes, 'keep');
  assert.equal('goal' in s.iterations[0], false);
  assert.equal(s.iterations[1].goal, 'Ship');
});

test('drops a project priority that is not a finite number and a descoped that is not a boolean', () => {
  const s = migrateState(base({
    projects: [
      { id: 'a', priority: 'high', descoped: 'false' },
      { id: 'b', priority: null, descoped: 1 },
      { id: 'c', priority: Infinity },
      { id: 'd', priority: 2, descoped: true },
      { id: 'e', priority: 0, descoped: false },
    ],
  }));
  for (const p of s.projects.slice(0, 3)) {
    assert.equal('priority' in p, false);
    assert.equal('descoped' in p, false);
  }
  assert.equal(s.projects[3].priority, 2);
  assert.equal(s.projects[3].descoped, true);
  assert.equal(s.projects[4].priority, 0);
  assert.equal(s.projects[4].descoped, false);
});

test('drops iterations whose startDate is not a real YYYY-MM-DD day, and their assignments and week notes', () => {
  const s = migrateState(base({
    people: [{ id: 'u', name: 'U' }],
    projects: [{ id: 'p', name: 'P', color: '#fff' }],
    iterations: [
      { id: 'ok', startDate: '2026-01-05' },
      { id: 'word', startDate: 'soon' },
      { id: 'empty', startDate: '' },
      { id: 'month', startDate: '2026-13-45' },
      { id: 'feb', startDate: '2026-02-30' },
      { id: 'missing' },
    ],
    assignments: [
      { id: 'a1', personId: 'u', weekId: 'ok:0', projectId: 'p' },
      { id: 'a2', personId: 'u', weekId: 'word:0', projectId: 'p' },
      { id: 'a3', personId: 'u', weekId: 'word:1', projectId: '__fr__' },
      { id: 'a4', personId: 'u', weekId: 'feb:1', projectId: 'p' },
    ],
    weekNotes: { 'ok:0': 'Keep', 'word:0': 'Drop' },
  }));
  assert.deepEqual(s.iterations.map(i => i.id), ['ok']);
  assert.deepEqual(s.assignments.map(a => a.id), ['a1']);
  assert.deepEqual(s.weekNotes, { 'ok:0': 'Keep' });
});

test('keeps real days in years 0–99 and the work of an iteration id that survives', () => {
  const s = migrateState(base({
    people: [{ id: 'u', name: 'U' }],
    projects: [{ id: 'p', name: 'P', color: '#fff' }],
    iterations: [
      { id: 'old', startDate: '0096-02-29' },
      { id: 'dup', startDate: '2026-01-05' },
      { id: 'dup', startDate: 'soon' },
    ],
    assignments: [
      { id: 'a1', personId: 'u', weekId: 'old:0', projectId: 'p' },
      { id: 'a2', personId: 'u', weekId: 'dup:1', projectId: 'p' },
    ],
    weekNotes: { 'dup:0': 'Keep' },
  }));
  assert.deepEqual(s.iterations, [{ id: 'old', startDate: '0096-02-29' }, { id: 'dup', startDate: '2026-01-05' }]);
  assert.deepEqual(s.assignments.map(a => a.id), ['a1', 'a2']);
  assert.deepEqual(s.weekNotes, { 'dup:0': 'Keep' });
});

test('drops assignments for removed people or projects so capacity matches the chart', () => {
  const s = migrateState({
    title: 't',
    people: [{ id: 'p1', name: 'A' }],
    projects: [{ id: 'x', name: 'X', color: '#fff', driId: null }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' },
      { id: 'a2', personId: 'p1', weekId: 'i1:0', projectId: 'gone' },
      { id: 'a3', personId: 'ghost', weekId: 'i1:1', projectId: 'x' },
      { id: 'a4', personId: 'p1', weekId: 'i1:1', projectId: '__pto__' },
    ],
  });
  assert.deepEqual(s.assignments.map(a => a.id), ['a1', 'a4']);
  assert.deepEqual(deriveCapacity(s).plannedByProject, { x: 1 });
});

test('drops assignments whose week is in no iteration of the plan so capacity matches the chart', () => {
  const s = migrateState(base({
    people: [{ id: 'u', name: 'U' }],
    projects: [{ id: 'p', name: 'P', color: '#fff' }],
    iterations: [{ id: 'i', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a', personId: 'u', weekId: 'i:0', projectId: 'p' },
      { id: 'b', personId: 'u', weekId: 'gone:0', projectId: 'p' },
      { id: 'c', personId: 'u', weekId: 'gone:1', projectId: '__fr__' },
    ],
  }));
  assert.deepEqual(s.assignments.map(a => a.id), ['a']);
  const cap = deriveCapacity(s);
  assert.deepEqual(cap.plannedByProject, { p: 1 });
  assert.equal(cap.frWeeksInPlan, 0);
});

test('keeps the assignments array when every assignment has a person and project', () => {
  const assignments = [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }];
  const s = migrateState({
    title: 't',
    people: [{ id: 'p1', name: 'A' }],
    projects: [{ id: 'x', name: 'X', color: '#fff' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments,
  });
  assert.equal(s.assignments, assignments);
});
