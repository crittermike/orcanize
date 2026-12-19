import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextQuarterName, nextQuarterState } from '../src/nextQuarter.ts';
import type { PlanState } from '../src/types.ts';

const source = (): PlanState => ({
  title: 'Q3',
  people: [{ id: 'p1', name: 'Ada' }],
  projects: [{
    id: 'x', name: 'Exports', color: 'blue', driId: 'p1', url: 'https://github.com/o/r/issues/1',
    estimateEM: 3, priority: 1, notes: 'n', releaseDate: '2026-09-30',
    milestones: [{ id: 'm1', name: 'M1', releaseDate: '2026-08-15' }],
  }],
  // Out of order on purpose; the last one starts 2026-09-14 and ends Sunday 2026-09-27.
  iterations: [
    { id: 'i2', startDate: '2026-08-31', goal: 'b' },
    { id: 'i1', startDate: '2026-08-17', goal: 'a' },
    { id: 'i3', startDate: '2026-09-14' },
  ],
  assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' }],
  weekNotes: { 'i1:0': 'note' },
  quarter: { engineers: 4, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [{ id: 'b', label: 'Bugs', pct: 10 }] },
});

const ids = () => { let n = 0; return () => `new${++n}`; };

test('carries people, projects and quarter over and drops assignments and notes', () => {
  const s = source();
  const next = nextQuarterState(s, 'Q3 (next)', ids());
  assert.equal(next.title, 'Q3 (next)');
  assert.deepEqual(next.people, s.people);
  assert.deepEqual(next.projects, s.projects);
  assert.deepEqual(next.quarter, s.quarter);
  assert.deepEqual(next.assignments, []);
  assert.equal(next.weekNotes, undefined);
  next.projects[0].milestones![0].name = 'changed';
  next.quarter!.buffers[0].pct = 50;
  assert.equal(s.projects[0].milestones![0].name, 'M1');
  assert.equal(s.quarter!.buffers[0].pct, 10);
});

test('starts the same number of iterations the Monday after the last one ends, with new IDs', () => {
  const next = nextQuarterState(source(), 'n', ids());
  assert.deepEqual(next.iterations, [
    { id: 'new1', startDate: '2026-09-28' },
    { id: 'new2', startDate: '2026-10-12' },
    { id: 'new3', startDate: '2026-10-26' },
  ]);
});

test('moves an off-Monday follow-on start to the next Monday, across DST and year ends', () => {
  const s = source();
  s.iterations = [{ id: 'i', startDate: '2026-12-23' }]; // Wednesday; ends Tuesday 2027-01-05
  assert.equal(nextQuarterState(s, 'n', ids()).iterations[0].startDate, '2027-01-11');
  s.iterations = [{ id: 'i', startDate: '2026-10-19' }]; // Monday; next starts across the DST change
  assert.equal(nextQuarterState(s, 'n', ids()).iterations[0].startDate, '2026-11-02');
});

test('keeps no iterations when the source plan has none', () => {
  const s = source();
  s.iterations = [];
  assert.deepEqual(nextQuarterState(s, 'n', ids()).iterations, []);
});

test('gives null when a follow-on iteration would start after 9999', () => {
  const s = source();
  s.iterations = [{ id: 'i', startDate: '9999-12-20' }];
  assert.equal(nextQuarterState(s, 'n', ids()), null);
  s.iterations = ['a', 'b', 'c'].map((id, i) => ({ id, startDate: ['9999-11-01', '9999-11-15', '9999-11-29'][i] }));
  assert.equal(nextQuarterState(s, 'n', ids()), null); // the third would start 9999-12-27 + 14 days
  s.iterations = [{ id: 'i', startDate: '9999-11-29' }];
  assert.deepEqual(nextQuarterState(s, 'n', ids())?.iterations, [{ id: 'new1', startDate: '9999-12-13' }]);
});

test('nextQuarterName never cuts an emoji in half', () => {
  assert.equal(nextQuarterName('a'.repeat(192) + '😀'), 'a'.repeat(192) + ' (next)');
  assert.equal(nextQuarterName('a'.repeat(191) + '😀'), 'a'.repeat(191) + '😀 (next)');
});

test('nextQuarterName keeps the whole " (next)" suffix within the name limit', () => {
  assert.equal(nextQuarterName('  Q3 '), 'Q3 (next)');
  assert.equal(nextQuarterName(''), 'Untitled plan (next)');
  assert.equal(nextQuarterName('   '), 'Untitled plan (next)');
  const long = nextQuarterName('x'.repeat(200));
  assert.equal(long.length, 200);
  assert.ok(long.endsWith('x (next)'));
  // A cut that lands on a space doesn't leave a double space before the suffix.
  assert.equal(nextQuarterName(`${'y'.repeat(192)} zzzz`), `${'y'.repeat(192)} (next)`);
});

test('nextQuarterName does not stack " (next)" suffixes', () => {
  assert.equal(nextQuarterName('Q3 (next)'), 'Q3 (next)');
  assert.equal(nextQuarterName('Q3 (next) '), 'Q3 (next)');
  assert.equal(nextQuarterName('Q3 (next) (next)'), 'Q3 (next)');
  assert.equal(nextQuarterName('Q3  (next)'), 'Q3 (next)');
  assert.equal(nextQuarterName('Q3 (Next)'), 'Q3 (next)');
  assert.equal(nextQuarterName('Q3 (NEXT) (next)'), 'Q3 (next)');
  assert.equal(nextQuarterName('Q3 (next) plan'), 'Q3 (next) plan (next)');
  assert.equal(nextQuarterName('Q3 (Next) plan'), 'Q3 (Next) plan (next)');
});
