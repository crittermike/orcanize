import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvField, exportAllocationCsv, noAllocationMessage } from '../src/exportCsv.ts';
import type { PlanState } from '../src/types.ts';

const state = (overrides: Partial<PlanState> = {}): PlanState => ({
  title: 'Plan',
  people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Lovelace, "Countess"' }],
  projects: [
    { id: 'a', name: 'Exports', color: '#000', driId: null, milestones: [{ id: 'm1', name: 'Beta' }] },
    { id: 'b', name: 'Search', color: '#000', driId: null, descoped: true },
  ],
  iterations: [{ id: 'i1', startDate: '2026-12-28' }, { id: 'i2', startDate: '2027-01-11' }],
  assignments: [],
  ...overrides,
});

const rows = (csv: string | null) => {
  assert.ok(csv !== null);
  return csv.split('\r\n');
};

test('header lists each chart week start date in chart order, CRLF endings', () => {
  const csv = exportAllocationCsv(state());
  assert.ok(csv.endsWith('\r\n'));
  assert.equal(rows(csv)[0], 'Person,2026-12-28,2027-01-04,2027-01-11,2027-01-18');
});

test('one row per person in plan order; empty weeks stay empty', () => {
  const r = rows(exportAllocationCsv(state()));
  assert.equal(r[1], 'Ada,,,,');
  assert.equal(r[2], '"Lovelace, ""Countess""",,,,');
  assert.equal(r.length, 4);
});

test('a blank or whitespace-only person name is labeled "Unnamed person"', () => {
  const r = rows(exportAllocationCsv(state({ people: [{ id: 'p1', name: '   ' }, { id: 'p2', name: '' }] })));
  assert.equal(r[1], 'Unnamed person,,,,');
  assert.equal(r[2], 'Unnamed person,,,,');
});

test('cells list projects, milestones, descoped projects and sentinels', () => {
  const r = rows(exportAllocationCsv(state({
    assignments: [
      { id: '1', personId: 'p1', weekId: 'i1:0', projectId: 'a' },
      { id: '2', personId: 'p1', weekId: 'i1:0', projectId: 'a', milestoneId: 'm1' },
      { id: '3', personId: 'p1', weekId: 'i1:1', projectId: 'b' },
      { id: '4', personId: 'p1', weekId: 'i2:0', projectId: '__pto__' },
      { id: '5', personId: 'p1', weekId: 'i2:1', projectId: '__fr__' },
      { id: '6', personId: 'p2', weekId: 'i2:1', projectId: '__unavailable__' },
      { id: '7', personId: 'p2', weekId: 'i1:0', projectId: 'gone' },
    ],
  })));
  assert.equal(r[1], 'Ada,Exports; Exports · Beta,Search,PTO,First responder duty');
  assert.equal(r[2], '"Lovelace, ""Countess""",,,,Not available');
});

test('unavailable hides other work in that week, as in the chart', () => {
  const r = rows(exportAllocationCsv(state({
    assignments: [
      { id: '1', personId: 'p1', weekId: 'i1:0', projectId: 'a' },
      { id: '2', personId: 'p1', weekId: 'i1:0', projectId: '__unavailable__' },
    ],
  })));
  assert.equal(r[1], 'Ada,Not available,,,');
});

test('distinct projects sharing a name each appear', () => {
  const s = state();
  s.projects.push({ id: 'c', name: 'Exports', color: '#000', driId: null });
  s.assignments = [
    { id: '1', personId: 'p1', weekId: 'i1:0', projectId: 'a' },
    { id: '2', personId: 'p1', weekId: 'i1:0', projectId: 'c' },
  ];
  assert.equal(rows(exportAllocationCsv(s))[1], 'Ada,Exports; Exports,,,');
});

test('project IDs named like Object properties resolve to their projects', () => {
  const s = state();
  s.projects.push({ id: 'constructor', name: 'Ctor', color: '#000', driId: null });
  s.assignments = [
    { id: '1', personId: 'p1', weekId: 'i1:0', projectId: 'constructor' },
    { id: '2', personId: 'p1', weekId: 'i1:1', projectId: 'toString' },
  ];
  assert.equal(rows(exportAllocationCsv(s))[1], 'Ada,Ctor,,,');
});

test('returns null when the plan has no people or no iterations', () => {
  assert.equal(exportAllocationCsv(state({ people: [] })), null);
  assert.equal(exportAllocationCsv(state({ iterations: [] })), null);
  assert.equal(exportAllocationCsv(state({ people: [], iterations: [] })), null);
});

test('csvField quotes commas, quotes and newlines and defuses formulas', () => {
  assert.equal(csvField('plain'), 'plain');
  assert.equal(csvField('a\nb'), '"a\nb"');
  assert.equal(csvField('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvField('-1,2'), `"'-1,2"`);
});

test('noAllocationMessage names what the plan is missing', () => {
  assert.equal(noAllocationMessage(state({ people: [] })), 'This plan has no people yet. Add a person, then download the allocation.');
  assert.equal(noAllocationMessage(state({ iterations: [] })), 'This plan has no iterations yet. Add an iteration, then download the allocation.');
  assert.equal(noAllocationMessage(state({ people: [], iterations: [] })), 'This plan has no people or iterations yet. Add both, then download the allocation.');
});
