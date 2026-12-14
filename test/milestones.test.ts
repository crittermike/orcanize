import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addCalendarDays, filterPickerProjects, milestoneLabel, milestoneOf, pruneMilestoneRefs, releasesByWeek, removeMilestone, sameSlot, sanitizeMilestones, scheduledReleases,
  setAssignmentMilestone, syncGitHubMilestones, workAfterShip, describeWorkAfterShip, withAssignmentAdded, withAssignmentMoved,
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

test('workAfterShip counts only weeks that start after the ship date', () => {
  const state = {
    iterations: [{ id: 'i1', startDate: '2026-03-02' }, { id: 'i2', startDate: '2026-03-16' }],
    projects: [
      { id: 'p', name: 'P', color: '#fff', releaseDate: '2026-03-09', milestones: [{ id: 'm', name: 'M', releaseDate: '2026-03-02' }] },
      { id: 'd', name: 'D', color: '#fff', releaseDate: '2026-03-01', descoped: true },
      { id: 'n', name: 'N', color: '#fff' },
    ],
    assignments: [
      { id: 'a1', personId: 'x', weekId: 'i1:0', projectId: 'p' },
      { id: 'a2', personId: 'x', weekId: 'i1:1', projectId: 'p', milestoneId: 'm' }, // week of Mar 9 contains the project ship date
      { id: 'a3', personId: 'x', weekId: 'i2:0', projectId: 'p' },
      { id: 'a4', personId: 'y', weekId: 'i2:1', projectId: 'p', milestoneId: 'm' },
      { id: 'a5', personId: 'x', weekId: 'i2:1', projectId: '__pto__' },
      { id: 'a6', personId: 'x', weekId: 'i2:1', projectId: 'd' },
      { id: 'a7', personId: 'x', weekId: 'i2:1', projectId: 'n' },
    ],
  } as unknown as PlanState;
  assert.deepEqual(workAfterShip(state), [
    { projectId: 'p', releaseDate: '2026-03-09', weeks: 2, lastWeekStart: '2026-03-23' },
    { projectId: 'p', milestoneId: 'm', releaseDate: '2026-03-02', weeks: 2, lastWeekStart: '2026-03-23' },
  ]);
  assert.equal(
    describeWorkAfterShip({ releaseDate: '2026-03-06', weeks: 3, lastWeekStart: '2026-03-23' }),
    'Ships Mar 6 · 3 assignment-weeks planned after, last week of Mar 23',
  );
});

test('workAfterShip is empty when the ship date moves later', () => {
  const state = {
    iterations: [{ id: 'i1', startDate: '2026-03-02' }],
    projects: [{ id: 'p', name: 'P', color: '#fff', releaseDate: '2026-03-09' }],
    assignments: [{ id: 'a', personId: 'x', weekId: 'i1:1', projectId: 'p' }],
  } as unknown as PlanState;
  assert.deepEqual(workAfterShip(state), []);
  assert.equal(workAfterShip({ ...state, projects: [{ ...state.projects[0], releaseDate: '2026-03-08' }] })[0]?.weeks, 1);
});

test('adding or moving an assignment that changes nothing returns the same plan', () => {
  const s = {
    title: 'T', people: [], iterations: [],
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

test('moving an assignment onto the same slot merges it', () => {
  const s = {
    title: 'T', people: [], iterations: [], projects: [],
    assignments: [
      { id: 'a1', personId: 'u1', weekId: 'w:0', projectId: 'p' },
      { id: 'a2', personId: 'u2', weekId: 'w:0', projectId: 'p' },
    ],
  } as unknown as PlanState;
  assert.deepEqual(withAssignmentMoved(s, 'a1', 'u2', 'w:0').assignments.map(a => a.id), ['a2']);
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
