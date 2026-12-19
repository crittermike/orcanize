import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addCalendarDays, filterPickerProjects, isCalendarDay, milestoneLabel, pickerEnterChoice, milestoneOf, noReleasesMessage, pruneMilestoneRefs, releasesByWeek, removeMilestone, sameSlot, sanitizeMilestones, scheduledReleases,
  setAssignmentMilestone, syncGitHubMilestones, withAssignmentAdded, withAssignmentMoved,
} from '../src/milestones.ts';
import type { Assignment, PlanState, Project } from '../src/types.ts';

const ids = () => { let n = 0; return () => `new${++n}`; };
const A = { name: 'Alpha', url: 'https://github.com/o/r/issues/1' };
const B = { name: 'Beta', url: 'https://github.com/o/r/issues/2' };

test('adds found milestones when the project has none', () => {
  assert.deepEqual(syncGitHubMilestones(undefined, [A, B], ids()), [
    { id: 'new1', ...A, github: true },
    { id: 'new2', ...B, github: true },
  ]);
});

test('returns the same array when nothing changed', () => {
  const existing = syncGitHubMilestones(undefined, [A, B], ids());
  assert.equal(syncGitHubMilestones(existing, [A, B], ids()), existing);
  assert.equal(syncGitHubMilestones(undefined, [], ids()), undefined);
});

test('updates names, keeps ids and ship dates, follows GitHub order', () => {
  const existing = [
    { id: 'a', ...A, github: true as const, releaseDate: '2026-11-02' },
    { id: 'b', ...B, github: true as const },
  ];
  assert.deepEqual(syncGitHubMilestones(existing, [{ ...B, name: 'Beta 2' }, A], ids()), [
    { id: 'b', name: 'Beta 2', url: B.url, github: true },
    { id: 'a', ...A, github: true, releaseDate: '2026-11-02' },
  ]);
});

test('links an earlier manual import by URL', () => {
  const out = syncGitHubMilestones([{ id: 'a', name: 'old', url: A.url }], [A], ids());
  assert.deepEqual(out, [{ id: 'a', ...A, github: true }]);
});

test('flags synced milestones that are gone, and clears the flag when they return', () => {
  const existing = [{ id: 'a', ...A, github: true as const }, { id: 'b', ...B, github: true as const }];
  const gone = syncGitHubMilestones(existing, [B], ids())!;
  assert.deepEqual(gone, [{ id: 'a', ...A, github: true, goneFromGitHub: true }, { id: 'b', ...B, github: true }]);
  assert.equal(syncGitHubMilestones(gone, [B], ids()), gone);
  assert.deepEqual(syncGitHubMilestones(gone, [A, B], ids()), existing);
});

test('leaves manual milestones untouched and in place', () => {
  const manual = { id: 'm', name: 'Manual', releaseDate: '2026-12-01' };
  const out = syncGitHubMilestones([manual, { id: 'a', ...A, github: true }], [A, B], ids());
  assert.deepEqual(out, [manual, { id: 'a', ...A, github: true }, { id: 'new1', ...B, github: true }]);
  assert.equal(out![0], manual);
});

test('hides a project release when one of its milestones ships the same day', () => {
  const project = (releaseDate: string) => ({
    id: 'p', name: 'P', color: '#fff', driId: null, releaseDate,
    milestones: [{ id: 'm1', name: 'M1', releaseDate: '2026-11-13' }, { id: 'm2', name: 'M2', releaseDate: '2026-11-27' }],
  });
  assert.deepEqual(scheduledReleases([project('2026-11-27')]).map(r => r.key), ['p:m1', 'p:m2']);
  assert.deepEqual(scheduledReleases([project('2026-11-30')]).map(r => r.key), ['p:m1', 'p:m2', 'p']);
});

test('orders same-day releases by display name, so a blank name sorts as "Untitled project"', () => {
  const project = (id: string, name: string) => ({ id, name, color: '#fff', driId: null, releaseDate: '2027-01-06' });
  const releases = scheduledReleases([project('a', 'Alpha'), project('b', '  '), project('z', 'Zeta')]);
  assert.deepEqual(releases.map(r => r.key), ['a', 'b', 'z']);
});

test('releasesByWeek attaches each release card forecast by key', () => {
  const project = {
    id: 'p', name: 'P', color: '#fff', driId: null, releaseDate: '2026-11-30',
    milestones: [{ id: 'm1', name: 'M1', releaseDate: '2026-11-26' }],
  };
  const late = { status: 'late' as const, finishWeek: '2027-03-22' };
  const byWeek = releasesByWeek([project], [{ id: 'w1', startDate: '2026-11-23' }, { id: 'w2', startDate: '2026-11-30' }], new Map([['p:m1', late]]));
  assert.deepEqual(byWeek.w1.map(r => r.forecast), [late]);
  assert.deepEqual(byWeek.w2.map(r => r.forecast), [undefined]);
});

test('releasesByWeek lists ship dates in the last week, which ends past year 9999', () => {
  const project = { id: 'a', name: 'A', color: '#fff', driId: null, releaseDate: '9999-12-30' };
  const byWeek = releasesByWeek([project], [{ id: 'v', startDate: '9999-12-20' }, { id: 'w', startDate: '9999-12-27' }]);
  assert.deepEqual(byWeek.v, []);
  assert.deepEqual(byWeek.w.map(r => r.key), ['a']);
});

test('addCalendarDays rolls over months, years and leap days', () => {
  assert.equal(addCalendarDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addCalendarDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addCalendarDays('2027-02-28', 1), '2027-03-01');
  assert.equal(addCalendarDays('2027-01-02', -3), '2026-12-30');
  assert.equal(addCalendarDays('2026-11-13', 0), '2026-11-13');
});

test('addCalendarDays adds whole days across DST changes in any time zone', () => {
  const tz = process.env.TZ;
  try {
    for (const zone of ['UTC', 'America/New_York', 'Europe/Berlin', 'Australia/Sydney']) {
      process.env.TZ = zone;
      assert.equal(addCalendarDays('2026-03-07', 1), '2026-03-08', zone);
      assert.equal(addCalendarDays('2026-03-08', 1), '2026-03-09', zone);
      assert.equal(addCalendarDays('2026-03-28', 2), '2026-03-30', zone);
      assert.equal(addCalendarDays('2026-10-31', 7), '2026-11-07', zone);
      assert.equal(addCalendarDays('2026-11-07', -7), '2026-10-31', zone);
      assert.equal(addCalendarDays('2026-04-04', 1), '2026-04-05', zone);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

/* ---------- assignment helpers ---------- */

const proj = (id: string, milestoneIds: string[] = []): Project => ({
  id, name: id, color: '#000', driId: null,
  ...(milestoneIds.length ? { milestones: milestoneIds.map(m => ({ id: m, name: m })) } : {}),
});
const asg = (id: string, projectId: string, milestoneId?: string, weekId = 'it1:0', personId = 'u1'): Assignment =>
  ({ id, personId, weekId, projectId, ...(milestoneId ? { milestoneId } : {}) });
const plan = (projects: Project[], assignments: Assignment[]): PlanState =>
  ({ title: 't', people: [], projects, iterations: [], assignments });

test('milestoneOf finds the project milestone by id', () => {
  const p = proj('p', ['m1', 'm2']);
  assert.equal(milestoneOf(p, 'm2'), p.milestones![1]);
  assert.equal(milestoneOf(p, 'm3'), undefined);
  assert.equal(milestoneOf(p, undefined), undefined);
  assert.equal(milestoneOf(p, ''), undefined);
  assert.equal(milestoneOf(undefined, 'm1'), undefined);
  assert.equal(milestoneOf(proj('q'), 'm1'), undefined);
});

test('milestoneLabel trims the name and labels blank names', () => {
  assert.equal(milestoneLabel({ name: '  M1: Export  ' }), 'M1: Export');
  assert.equal(milestoneLabel({ name: '' }), 'Untitled milestone');
  assert.equal(milestoneLabel({ name: ' \t ' }), 'Untitled milestone');
});

test('sameSlot treats "no milestone" as its own slot', () => {
  assert.equal(sameSlot(asg('a', 'p'), asg('b', 'p')), true);
  assert.equal(sameSlot(asg('a', 'p', 'm1'), asg('b', 'p', 'm1')), true);
  assert.equal(sameSlot(asg('a', 'p'), asg('b', 'p', 'm1')), false);
  assert.equal(sameSlot(asg('a', 'p', 'm1'), asg('b', 'p', 'm2')), false);
  assert.equal(sameSlot(asg('a', 'p'), asg('b', 'p', undefined, 'it1:1')), false);
});

test('sanitizeMilestones drops malformed entries and fields', () => {
  assert.equal(sanitizeMilestones('nope'), undefined);
  assert.equal(sanitizeMilestones([]), undefined);
  assert.equal(sanitizeMilestones([null, 3, { id: '' }, { name: 'x' }]), undefined);
  assert.deepEqual(sanitizeMilestones([
    { id: 'a', name: 'A', releaseDate: '2026-11-02', url: 'https://x/1' },
    { id: 'a', name: 'dupe' },
    { id: 'b', name: 7, releaseDate: '11/02/2026', url: '' },
    { id: 'c', name: 'C', goneFromGitHub: true },
    { id: 'd', name: 'D', github: true, goneFromGitHub: true },
  ]), [
    { id: 'a', name: 'A', releaseDate: '2026-11-02', url: 'https://x/1' },
    { id: 'b', name: '', releaseDate: undefined, url: undefined },
    { id: 'c', name: 'C', releaseDate: undefined, url: undefined },
    { id: 'd', name: 'D', releaseDate: undefined, url: undefined, github: true, goneFromGitHub: true },
  ]);
});

test('sanitizeMilestones drops ship dates that are not real calendar days', () => {
  const dates = ['2026-02-30', '2026-13-45', '2026-00-10', '2028-02-29', '2026-03-02'];
  const out = sanitizeMilestones(dates.map((releaseDate, i) => ({ id: `m${i}`, name: 'M', releaseDate })));
  assert.deepEqual(out?.map(m => m.releaseDate), [undefined, undefined, undefined, '2028-02-29', '2026-03-02']);
});

test('pruneMilestoneRefs clears stale milestone ids and dedupes collapsed slots', () => {
  const projects = [proj('p', ['m1']), proj('q')];
  const assignments = [asg('a', 'p'), asg('b', 'p', 'gone'), asg('c', 'p', 'm1'), asg('d', 'q', 'm1')];
  assert.deepEqual(pruneMilestoneRefs(assignments, projects), [asg('a', 'p'), asg('c', 'p', 'm1'), asg('d', 'q')]);
});

test('pruneMilestoneRefs returns the same array when nothing changed', () => {
  const assignments = [asg('a', 'p'), asg('b', 'p', 'm1')];
  assert.equal(pruneMilestoneRefs(assignments, [proj('p', ['m1'])]), assignments);
});

test('removeMilestone keeps its assignments as plain project work', () => {
  const state = plan([proj('p', ['m1', 'm2'])], [asg('a', 'p', 'm1'), asg('b', 'p', 'm2', 'it1:1')]);
  const out = removeMilestone(state, 'p', 'm1');
  assert.deepEqual(out.projects[0].milestones, [{ id: 'm2', name: 'm2' }]);
  assert.deepEqual(out.assignments, [asg('a', 'p'), asg('b', 'p', 'm2', 'it1:1')]);
  const empty = removeMilestone(out, 'p', 'm2');
  assert.equal(empty.projects[0].milestones, undefined);
  assert.deepEqual(empty.assignments, [asg('a', 'p'), asg('b', 'p', undefined, 'it1:1')]);
});

test('removeMilestone merges assignments that land in an existing plain slot', () => {
  const state = plan([proj('p', ['m1'])], [asg('a', 'p'), asg('b', 'p', 'm1')]);
  assert.deepEqual(removeMilestone(state, 'p', 'm1').assignments, [asg('a', 'p')]);
});

test('setAssignmentMilestone ignores unknown assignments, no-op changes and foreign milestones', () => {
  const state = plan([proj('p', ['m1']), proj('q', ['m9'])], [asg('a', 'p', 'm1'), asg('b', 'p')]);
  assert.equal(setAssignmentMilestone(state, 'zzz', 'm1'), state);
  assert.equal(setAssignmentMilestone(state, 'a', 'm1'), state);
  assert.equal(setAssignmentMilestone(state, 'b', undefined), state);
  assert.equal(setAssignmentMilestone(state, 'b', 'm9'), state);
});

test('setAssignmentMilestone moves an assignment, or merges it into an identical slot', () => {
  const state = plan([proj('p', ['m1', 'm2'])], [asg('a', 'p', 'm1'), asg('b', 'p')]);
  assert.deepEqual(setAssignmentMilestone(state, 'a', 'm2').assignments, [asg('a', 'p', 'm2'), asg('b', 'p')]);
  assert.deepEqual(setAssignmentMilestone(state, 'b', 'm1').assignments, [asg('a', 'p', 'm1')]);
  assert.deepEqual(setAssignmentMilestone(state, 'a', undefined).assignments, [asg('b', 'p')]);
});

test('adding or moving an assignment that changes nothing returns the same plan', () => {
  const s = {
    title: 'T', people: [{ id: 'u1', name: 'A' }, { id: 'u2', name: 'B' }], iterations: [{ id: 'w', startDate: '2026-01-05' }],
    projects: [{ id: 'p', name: 'P', color: 'blue' }],
    assignments: [{ id: 'a1', personId: 'u1', weekId: 'w:0', projectId: 'p' }],
  } as unknown as PlanState;
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:0', projectId: 'p' }, 'n'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:0', projectId: 'p', milestoneId: 'gone' }, 'n'), s);
  assert.equal(withAssignmentMoved(s, 'a1', 'u1', 'w:0'), s);
  assert.equal(withAssignmentMoved(s, 'missing', 'u2', 'w:1'), s);
  assert.deepEqual(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId: 'p' }, 'n').assignments[1],
    { id: 'n', personId: 'u1', weekId: 'w:1', projectId: 'p' });
  assert.deepEqual(withAssignmentMoved(s, 'a1', 'u2', 'w:1').assignments,
    [{ id: 'a1', personId: 'u2', weekId: 'w:1', projectId: 'p' }]);
});

test('an N/A person-week rejects a new project assignment but still accepts N/A', () => {
  const s = {
    title: 'T', people: [{ id: 'u1', name: 'A' }], iterations: [{ id: 'w', startDate: '2026-01-05' }],
    projects: [{ id: 'p', name: 'P', color: 'blue', milestones: [{ id: 'm', name: 'M' }] }],
    assignments: [
      { id: 'a1', personId: 'u1', weekId: 'w:0', projectId: 'p' },
      { id: 'na', personId: 'u1', weekId: 'w:1', projectId: '__unavailable__' },
    ],
  } as unknown as PlanState;
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId: 'p' }, 'n'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId: 'p', milestoneId: 'm' }, 'n'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId: '__pto__' }, 'n'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId: '__unavailable__' }, 'n'), s);
  assert.deepEqual(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:0', projectId: '__unavailable__' }, 'n').assignments[2],
    { id: 'n', personId: 'u1', weekId: 'w:0', projectId: '__unavailable__' });
});

test('moving an assignment onto the same slot merges it', () => {
  const s = {
    title: 'T', people: [{ id: 'u1', name: 'A' }, { id: 'u2', name: 'B' }], iterations: [{ id: 'w', startDate: '2026-01-05' }], projects: [],
    assignments: [
      { id: 'a1', personId: 'u1', weekId: 'w:0', projectId: 'p' },
      { id: 'a2', personId: 'u2', weekId: 'w:0', projectId: 'p' },
    ],
  } as unknown as PlanState;
  assert.deepEqual(withAssignmentMoved(s, 'a1', 'u2', 'w:0').assignments.map(a => a.id), ['a2']);
});

test('adding or moving an assignment to a person or week no longer in the plan returns the same plan', () => {
  const s = {
    title: 'T', people: [{ id: 'u1', name: 'A' }], iterations: [{ id: 'w', startDate: '2026-01-05' }],
    projects: [{ id: 'p', name: 'P', color: 'blue' }],
    assignments: [{ id: 'a1', personId: 'u1', weekId: 'w:0', projectId: 'p' }],
  } as unknown as PlanState;
  assert.equal(withAssignmentAdded(s, { personId: 'gone', weekId: 'w:1', projectId: 'p' }, 'n'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'removed:1', projectId: 'p' }, 'n'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:7', projectId: 'p' }, 'n'), s);
  assert.equal(withAssignmentMoved(s, 'a1', 'gone', 'w:1'), s);
  assert.equal(withAssignmentMoved(s, 'a1', 'u1', 'removed:0'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId: 'p' }, 'n').assignments.length, 2);
});

test('adding an assignment for a project no longer in the plan returns the same plan', () => {
  const s = {
    title: 'T', people: [{ id: 'u1', name: 'A' }], iterations: [{ id: 'w', startDate: '2026-01-05' }],
    projects: [{ id: 'p', name: 'P', color: 'blue' }],
    assignments: [{ id: 'a1', personId: 'u1', weekId: 'w:0', projectId: 'p' }],
  } as unknown as PlanState;
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:0', projectId: 'deleted' }, 'n'), s);
  assert.equal(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId: 'deleted', milestoneId: 'm' }, 'n'), s);
  for (const projectId of ['__pto__', '__fr__', '__unavailable__']) {
    assert.deepEqual(withAssignmentAdded(s, { personId: 'u1', weekId: 'w:1', projectId }, 'n').assignments[1],
      { id: 'n', personId: 'u1', weekId: 'w:1', projectId });
  }
});

test('picker filter matches the "Untitled …" labels of blank names', () => {
  const blank: Project = { id: 'p1', name: '  ', color: 'c' };
  const named: Project = {
    id: 'p2', name: 'Billing', color: 'c',
    milestones: [{ id: 'm1', name: '' }, { id: 'm2', name: 'Launch' }],
  };
  const pick = (q: string) => filterPickerProjects([blank, named], q)
    .map(r => [r.project.id, r.projectMatched, r.milestones.map(m => m.id)]);
  assert.deepEqual(pick('untitled'), [['p1', true, []], ['p2', false, ['m1']]]);
  assert.deepEqual(pick('untitled m'), [['p2', false, ['m1']]]);
  assert.deepEqual(pick('bill'), [['p2', true, ['m1', 'm2']]]);
  assert.deepEqual(pick('launch'), [['p2', false, ['m2']]]);
  assert.deepEqual(pick(''), [['p1', true, []], ['p2', true, ['m1', 'm2']]]);
});

test('picker Enter choice is the first matching project, or its first matching milestone', () => {
  const api: Project = { id: 'a', name: 'API v2', color: 'c', milestones: [{ id: 'm0', name: 'Beta' }] };
  const pub: Project = { id: 'b', name: 'Public API', color: 'c', milestones: [{ id: 'm1', name: 'Launch' }, { id: 'm2', name: 'Launch docs' }] };
  const choice = (q: string) => pickerEnterChoice(filterPickerProjects([api, pub], q));
  assert.deepEqual(choice('api'), { projectId: 'a', label: 'API v2' });
  assert.deepEqual(choice('launch'), { projectId: 'b', milestoneId: 'm1', label: 'Public API · Launch' });
  assert.equal(choice('pto'), null);
  assert.deepEqual(pickerEnterChoice([{ project: { id: 'x', name: '', color: 'c' }, milestones: [{ id: 'm', name: '' }], projectMatched: false }]),
    { projectId: 'x', milestoneId: 'm', label: 'Untitled project · Untitled milestone' });
});

test('noReleasesMessage explains when only descoped projects have ship dates', () => {
  const base = { color: '#000' };
  const none = noReleasesMessage([{ ...base, id: 'a', name: 'A' }]);
  assert.match(none, /has a ship date yet/);
  assert.match(noReleasesMessage([{ ...base, id: 'a', name: 'A', descoped: true }]), /has a ship date yet/);
  assert.match(noReleasesMessage([{ ...base, id: 'a', name: 'A', descoped: true, releaseDate: '2026-12-01' }]), /Descoped projects aren't included/);
  assert.match(noReleasesMessage([{ ...base, id: 'a', name: 'A', descoped: true, milestones: [{ id: 'm', name: 'M', releaseDate: '2026-12-01' }] }]), /Descoped projects aren't included/);
});

test('isCalendarDay accepts real days, including leap days and years 0001 and 9999', () => {
  for (const day of ['2024-02-29', '2000-02-29', '0001-01-01', '9999-12-31']) {
    assert.equal(isCalendarDay(day), true, day);
  }
});

test('isCalendarDay rejects impossible days, malformed strings and non-strings', () => {
  for (const value of ['2026-02-29', '2100-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-1-01', ' 2026-01-01', 20260101, null]) {
    assert.equal(isCalendarDay(value), false, String(value));
  }
});
