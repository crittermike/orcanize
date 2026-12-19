import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeProjects, addProjectToList, bufferRowNames, capacityPill, clampToRange, computeSegments, deriveCapacity, descopedTitle, estimateEmptyMessage, fitCutoffIndex, fmtGap, fmtNum, milestoneWeeks, numberInputValue, quarterInputWarnings, restoreProjectInList, segmentLabelParts, sortByPriority, WEEKS_PER_EM } from '../src/capacityShared.ts';
import type { PlanState, Project } from '../src/types.ts';

const state = (overrides: Partial<PlanState> = {}): PlanState => ({
  title: 'Test plan',
  people: [],
  projects: [],
  iterations: [],
  assignments: [],
  ...overrides,
});

test('unconfigured quarter has no capacity but uses default quarter inputs', () => {
  const capacity = deriveCapacity(state());

  assert.equal(capacity.hasConfiguredQuarter, false);
  assert.equal(capacity.capacityEM, 0);
  assert.equal(capacity.quarterEM, 65 / WEEKS_PER_EM);
  assert.equal(capacity.quarter.engineers, 5);
  assert.equal(capacity.quarter.weeksInQuarter, 13);
  assert.equal(capacity.quarter.weeksPerEM, WEEKS_PER_EM);
});

test('deducts first-responder weeks and buffers using the canonical EM conversion', () => {
  const capacity = deriveCapacity(state({
    quarter: {
      engineers: 8,
      weeksInQuarter: 10,
      firstResponderWeeks: 8,
      weeksPerEM: 2,
      buffers: [
        { id: 'b1', label: 'Operations', pct: 10 },
        { id: 'b2', label: 'Uncertainty', pct: 15 },
      ],
    },
  }));

  assert.equal(capacity.quarter.weeksPerEM, WEEKS_PER_EM);
  assert.equal(capacity.teamWeeks, 80);
  assert.equal(capacity.minusFR, 72);
  assert.equal(capacity.bufferPctSum, 25);
  assert.equal(capacity.remainingPct, 75);
  assert.equal(capacity.capacityEM, 13.5);
});

test('first-responder weeks beyond team weeks leave zero capacity, not negative', () => {
  const capacity = deriveCapacity(state({
    quarter: { engineers: 2, weeksInQuarter: 13, firstResponderWeeks: 30, weeksPerEM: WEEKS_PER_EM, buffers: [] },
    projects: [{ id: 'p1', name: 'P1', color: '#000', driId: null, estimateEM: 2 }],
  }));

  assert.equal(capacity.teamWeeks, 26);
  assert.equal(capacity.minusFR, 0);
  assert.equal(capacity.capacityEM, 0);
  assert.equal(capacity.gap, -2);
});

test('excludes descoped projects from demand', () => {
  const capacity = deriveCapacity(state({
    projects: [
      { id: 'active', name: 'Active', color: '#000', driId: null, estimateEM: 3 },
      { id: 'descoped', name: 'Descoped', color: '#000', driId: null, estimateEM: 8, descoped: true },
    ],
  }));

  assert.equal(capacity.demandEM, 3);
  assert.equal(capacity.gap, -3);
});

test('sums descoped estimates into descopedEM without changing demand', () => {
  const capacity = deriveCapacity(state({
    projects: [
      { id: 'active', name: 'Active', color: '#000', driId: null, estimateEM: 3 },
      { id: 'd1', name: 'D1', color: '#000', driId: null, estimateEM: 2, descoped: true },
      { id: 'd2', name: 'D2', color: '#000', driId: null, estimateEM: 1.5, descoped: true },
      { id: 'd3', name: 'D3', color: '#000', driId: null, descoped: true },
    ],
  }));

  assert.equal(capacity.descopedEM, 3.5);
  assert.equal(capacity.demandEM, 3);
});

test('excludes sentinel assignments and fractionally credits multi-project weeks', () => {
  const capacity = deriveCapacity(state({
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'w1', projectId: 'a' },
      { id: 'b1', personId: 'p1', weekId: 'w1', projectId: 'b' },
      { id: 'a2', personId: 'p1', weekId: 'w2', projectId: 'a' },
      { id: 'pto', personId: 'p1', weekId: 'w1', projectId: '__pto__' },
      { id: 'fr', personId: 'p1', weekId: 'w2', projectId: '__fr__' },
      { id: 'unavailable', personId: 'p1', weekId: 'w3', projectId: '__unavailable__' },
    ],
  }));

  assert.deepEqual(capacity.plannedByProject, { a: 1.5, b: 0.5 });
  assert.equal(capacity.frWeeksInPlan, 1);
});

test('a person-week marked N/A credits none of its hidden project work', () => {
  const capacity = deriveCapacity(state({
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'w1', projectId: 'a' },
      { id: 'b1', personId: 'p1', weekId: 'w1', projectId: 'b' },
      { id: 'na1', personId: 'p1', weekId: 'w1', projectId: '__unavailable__' },
      { id: 'a2', personId: 'p1', weekId: 'w2', projectId: 'a' },
      { id: 'a3', personId: 'p2', weekId: 'w1', projectId: 'a' },
    ],
  }));

  assert.deepEqual(capacity.plannedByProject, { a: 2 });
});

test('first-responder duty hidden under N/A is not counted as marked in plan', () => {
  const capacity = deriveCapacity(state({
    assignments: [
      { id: 'fr1', personId: 'p1', weekId: 'w1', projectId: '__fr__' },
      { id: 'na1', personId: 'p1', weekId: 'w1', projectId: '__unavailable__' },
      { id: 'fr2', personId: 'p1', weekId: 'w2', projectId: '__fr__' },
    ],
  }));

  assert.equal(capacity.frWeeksInPlan, 1);
});

test('milestone slots of one project share a week as a single project', () => {
  const capacity = deriveCapacity(state({
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'w1', projectId: 'a' },
      { id: 'a1m', personId: 'p1', weekId: 'w1', projectId: 'a', milestoneId: 'm1' },
      { id: 'b1', personId: 'p1', weekId: 'w1', projectId: 'b' },
      { id: 'a2', personId: 'p1', weekId: 'w2', projectId: 'a' },
      { id: 'a2m', personId: 'p1', weekId: 'w2', projectId: 'a', milestoneId: 'm1' },
    ],
  }));

  assert.deepEqual(capacity.plannedByProject, { a: 1.5, b: 0.5 });
});

test('plannedEMByProject is planned weeks divided by WEEKS_PER_EM', () => {
  const capacity = deriveCapacity(state({
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'w1', projectId: 'a' },
      { id: 'a1m', personId: 'p1', weekId: 'w1', projectId: 'a', milestoneId: 'm1' },
      { id: 'b1', personId: 'p1', weekId: 'w1', projectId: 'b' },
      { id: 'a2m', personId: 'p1', weekId: 'w2', projectId: 'a', milestoneId: 'm1' },
      { id: 'a3', personId: 'p2', weekId: 'w2', projectId: 'a' },
      { id: 'pto', personId: 'p2', weekId: 'w1', projectId: '__pto__' },
      { id: 'fr', personId: 'p2', weekId: 'w3', projectId: '__fr__' },
    ],
  }));

  assert.deepEqual(capacity.plannedByProject, { a: 2.5, b: 0.5 });
  assert.deepEqual(capacity.plannedEMByProject, { a: 2.5 / WEEKS_PER_EM, b: 0.5 / WEEKS_PER_EM });
  for (const id of ['__pto__', '__fr__']) assert.equal(id in capacity.plannedEMByProject, false);
});

test('plannedEM sums planned EM over non-descoped projects only', () => {
  const week = (id: string, weekId: string, projectId: string) => ({ id, personId: 'p1', weekId, projectId });
  const capacity = deriveCapacity(state({
    projects: [
      { id: 'a', name: 'Active', color: '#000' },
      { id: 'd', name: 'Descoped', color: '#000', descoped: true },
    ],
    assignments: [
      ...['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'].map((w, i) => week(`a${i}`, w, 'a')),
      ...['w9', 'w10', 'w11', 'w12'].map((w, i) => week(`d${i}`, w, 'd')),
    ],
  }));

  assert.equal(capacity.plannedEMByProject.d, 1);
  assert.equal(capacity.plannedEM, 2);
});

test('fmtNum shows a dash for non-finite input', () => {
  assert.equal(fmtNum(NaN), '—');
  assert.equal(fmtNum(Infinity), '—');
  assert.equal(fmtNum(-Infinity), '—');
});

test('fmtNum drops decimals for values that round to integers', () => {
  assert.equal(fmtNum(2), '2');
  assert.equal(fmtNum(1.96), '2');
  assert.equal(fmtNum(0), '0');
});

test('fmtNum rounds to one decimal by default', () => {
  assert.equal(fmtNum(1.25), '1.3');
  assert.equal(fmtNum(0.333), '0.3');
});

test('fmtNum rounds negative halves away from zero, like positive ones', () => {
  assert.equal(fmtNum(0.25), '0.3');
  assert.equal(fmtNum(-0.25), '-0.3');
  assert.equal(fmtNum(-1.25), '-1.3');
  assert.equal(fmtNum(-0.04), '0');
});

test('fmtNum rounds exact halves up despite floating-point noise', () => {
  assert.equal(fmtNum(1.005, 2), '1.01');
  assert.equal(fmtNum(-1.005, 2), '-1.01');
  assert.equal(fmtNum(0.145, 2), '0.15');
  assert.equal(fmtNum(2.675, 2), '2.68');
  assert.equal(fmtGap(-4.485), '4.49');
  const capacity = deriveCapacity(state({
    quarter: { engineers: 3, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [{ id: 'b', label: 'x', pct: 18 }] },
  })).capacityEM;
  assert.equal(fmtNum(capacity, 2), '8');
  const gap = deriveCapacity(state({
    projects: [{ id: 'p', name: 'P', color: '#000', estimateEM: 7 }],
    quarter: { engineers: 3, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [{ id: 'b', label: 'x', pct: 18 }] },
  })).gap;
  assert.equal(gap, 0.995);
  assert.equal(fmtGap(gap), '1');
});

test('the gap is cleaned of subtraction noise scaled to capacity and demand', () => {
  const quarter = { engineers: 39, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [{ id: 'b', label: 'x', pct: 18 }] };
  const capacity = deriveCapacity(state({ quarter })).capacityEM;
  assert.notEqual(capacity - 103.93, 0.005);
  const gap = deriveCapacity(state({
    projects: [{ id: 'p', name: 'P', color: '#000', estimateEM: 103.93 }],
    quarter,
  })).gap;
  assert.equal(gap, 0.005);
  assert.equal(fmtGap(gap), '0.01');
  assert.deepEqual(capacityPill(capacity, 103.93, true), {
    over: false,
    under: true,
    amount: '0.01',
    title: '0.01 EM of capacity unplanned',
  });
});

test('capacityPill flags over capacity only beyond its tolerance and for a configured quarter', () => {
  assert.deepEqual(capacityPill(10, 12.5, true), { over: true, under: false, amount: '2.5', title: 'Over capacity by 2.5 EM' });
  assert.equal(capacityPill(10, 10.00005, true).over, false);
  assert.equal(capacityPill(10, 12.5, false).over, false);
});

test('fmtNum honors a custom maxDecimals', () => {
  assert.equal(fmtNum(1.234, 2), '1.23');
  assert.equal(fmtNum(1.6, 0), '2');
});

const segProj = (id: string, em: number): Project => ({ id, name: id.toUpperCase(), color: '#bfdbfe', driId: null, estimateEM: em });
const estimate = (p: Project) => p.estimateEM ?? 0;

test('computeSegments skips zero-EM projects and stacks the rest', () => {
  const segments = computeSegments([segProj('a', 2), segProj('b', 0), segProj('c', 3), segProj('d', 5)], estimate, 20, 100, true);

  assert.deepEqual(segments.map(s => s.id), ['a', 'c', 'd']);
  assert.deepEqual(segments.map(s => s.pct), [10, 15, 25]);
  assert.deepEqual(segments.map(s => s.startPct), [0, 10, 25]);
  assert.equal(segments[2].name, 'D');
  assert.equal(segments[2].em, 5);
});

test('computeSegments labels a blank-named project "Untitled project"', () => {
  const segments = computeSegments([{ ...segProj('a', 2), name: '  ' }], estimate, 20, 100, true);
  assert.equal(segments[0].name, 'Untitled project');
});

test('computeSegments marks a project over capacity unless its whole estimate fits', () => {
  const projects = [segProj('a', 2), segProj('b', 3), segProj('c', 1), segProj('d', 1)];

  const exact = computeSegments(projects, estimate, 10, 5, true);
  assert.deepEqual(exact.map(s => s.overCapacity), [false, false, true, true]);

  const straddling = computeSegments(projects, estimate, 10, 4, true);
  assert.deepEqual(straddling.map(s => s.overCapacity), [false, true, true, true]);
});

test('fitCutoffIndex and computeSegments agree on a straddling project', () => {
  const projects = [segProj('a', 6), segProj('b', 6)];

  assert.equal(fitCutoffIndex(projects, estimate, 10, true), 1);
  assert.deepEqual(computeSegments(projects, estimate, 12, 10, true).map(s => s.overCapacity), [false, true]);
});

test('fitCutoffIndex fits estimates that add up exactly to capacity', () => {
  const projects = [segProj('a', 0.1), segProj('b', 0.2), segProj('c', 0.7)];

  assert.equal(fitCutoffIndex(projects, estimate, 1, true), -1);
  assert.deepEqual(computeSegments(projects, estimate, 1, 1, true).map(s => s.overCapacity), [false, false, false]);
});

test('fitCutoffIndex allows floating-point slack up to its tolerance', () => {
  assert.equal(fitCutoffIndex([segProj('a', 0.1), segProj('b', 0.2)], estimate, 0.3, true), -1);
  assert.equal(fitCutoffIndex([segProj('a', 1.00005)], estimate, 1, true), -1);
  assert.equal(fitCutoffIndex([segProj('a', 1.0002)], estimate, 1, true), 0);
});

test('fitCutoffIndex counts zero-estimate projects in priority order', () => {
  const projects = [segProj('a', 4), segProj('b', 0), segProj('c', 2), segProj('d', 0)];

  assert.equal(fitCutoffIndex(projects, estimate, 5, true), 2);
  assert.deepEqual(computeSegments(projects, estimate, 6, 5, true).map(s => [s.id, s.overCapacity]), [['a', false], ['c', true]]);
});

test('fitCutoffIndex is -1 without a configured quarter', () => {
  assert.equal(fitCutoffIndex([segProj('a', 6), segProj('b', 6)], estimate, 0, false), -1);
});

test('computeSegments never marks over capacity without a configured quarter', () => {
  const segments = computeSegments([segProj('a', 2), segProj('b', 3)], estimate, 10, 0, false);

  assert.deepEqual(segments.map(s => s.overCapacity), [false, false]);
});

const proj = (id: string, priority?: number): Project => ({ id, name: id, color: '#000', driId: null, priority });

test('sortByPriority puts lower priority first and unprioritized projects last', () => {
  const all = [proj('none'), proj('low', 5), proj('high', 1)];

  assert.deepEqual(sortByPriority(all, all).map(p => p.id), ['high', 'low', 'none']);
});

test('sortByPriority keeps allProjects order for equal or missing priorities', () => {
  const all = [proj('a'), proj('b', 2), proj('c'), proj('d', 2)];
  const active = [all[3], all[2], all[1], all[0]];

  assert.deepEqual(sortByPriority(active, all).map(p => p.id), ['b', 'd', 'a', 'c']);
});

test('activeProjects drops descoped projects and lists the rest by priority', () => {
  const all = [
    { id: 'a', name: 'A', color: 'c', priority: 2 },
    { id: 'b', name: 'B', color: 'c', priority: 3 },
    { id: 'x', name: 'X', color: 'c', priority: 0, descoped: true },
    { id: 'c', name: 'C', color: 'c', priority: 1 },
  ] as Project[];
  assert.deepEqual(activeProjects(all).map(p => p.id), ['c', 'a', 'b']);
});

test('sortByPriority does not mutate its input', () => {
  const all = [proj('a', 3), proj('b', 1)];
  const active = [...all];

  sortByPriority(active, all);
  assert.deepEqual(active.map(p => p.id), ['a', 'b']);
});

test('restoring a descoped project gives it a unique priority after every active project', () => {
  const proj = (id: string, priority: number, descoped = false): Project =>
    ({ id, name: id, color: 'blue', priority, descoped });
  // A was descoped at priority 1; B and C were then renumbered to 1 and 2.
  const projects = [proj('a', 1, true), proj('b', 1), proj('c', 2)];

  const restored = restoreProjectInList(projects, 'a');

  assert.deepEqual(restored.map(p => [p.id, p.priority, p.descoped]), [['a', 3, false], ['b', 1, false], ['c', 2, false]]);
  assert.deepEqual(sortByPriority(restored, restored).map(p => p.id), ['b', 'c', 'a']);
  assert.equal(restoreProjectInList(restored, 'b'), restored);
});

test('restoring a project into a plan with unranked projects still puts it last with unique ranks', () => {
  const proj = (id: string, priority?: number, descoped = false): Project =>
    ({ id, name: id, color: 'blue', priority, descoped });
  const projects = [proj('a', 1, true), proj('b', undefined), proj('c', 1), proj('d', undefined)];

  const restored = restoreProjectInList(projects, 'a');

  assert.deepEqual(sortByPriority(restored, restored).map(p => p.id), ['c', 'b', 'd', 'a']);
  assert.deepEqual(restored.map(p => [p.id, p.priority]), [['a', 4], ['b', 2], ['c', 1], ['d', 3]]);
});

test('adding a project to an all-ranked list gives it the next priority', () => {
  const proj = (id: string, priority?: number, descoped = false): Project =>
    ({ id, name: id, color: 'blue', priority, descoped });
  const projects = [proj('a', 2), proj('b', 1), proj('x', 5, true)];

  const added = addProjectToList(projects, { id: 'c', name: 'c', color: 'blue' });

  assert.deepEqual(added.map(p => [p.id, p.priority]), [['a', 2], ['b', 1], ['x', 5], ['c', 3]]);
  assert.equal(added[0], projects[0]);
});

test('adding a project to a plan with unranked projects puts it last with unique ranks', () => {
  const proj = (id: string, priority?: number, descoped = false): Project =>
    ({ id, name: id, color: 'blue', priority, descoped });
  const projects = [proj('a', 1), proj('b', undefined), proj('x', 2, true), proj('d', undefined)];

  const added = addProjectToList(projects, { id: 'c', name: 'c', color: 'blue' });
  const active = added.filter(p => !p.descoped);

  assert.deepEqual(sortByPriority(active, added).map(p => p.id), ['a', 'b', 'd', 'c']);
  assert.deepEqual(active.map(p => [p.id, p.priority]), [['a', 1], ['b', 2], ['d', 3], ['c', 4]]);
});

test('negative buffers and first-responder weeks do not inflate capacity', () => {
  const quarter = { engineers: 5, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] };
  const full = deriveCapacity(state({ quarter })).capacityEM;
  assert.equal(full, 16.25);
  assert.equal(deriveCapacity(state({ quarter: { ...quarter, buffers: [{ id: 'b', label: 'x', pct: -20 }] } })).capacityEM, full);
  assert.equal(deriveCapacity(state({ quarter: { ...quarter, firstResponderWeeks: -4 } })).capacityEM, full);
  assert.equal(deriveCapacity(state({ quarter: { ...quarter, buffers: [{ id: 'b', label: 'x', pct: 150 }] } })).capacityEM, 0);
});

test('negative engineers or weeks in quarter give zero capacity', () => {
  const quarter = { engineers: 5, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] };
  const both = deriveCapacity(state({ quarter: { ...quarter, engineers: -5, weeksInQuarter: -13 } }));
  assert.equal(both.teamWeeks, 0);
  assert.equal(both.capacityEM, 0);
  assert.equal(deriveCapacity(state({ quarter: { ...quarter, engineers: -5 } })).capacityEM, 0);
  assert.equal(deriveCapacity(state({ quarter: { ...quarter, weeksInQuarter: -13 } })).capacityEM, 0);
});

test('clampToRange clamps to min and max', () => {
  assert.equal(clampToRange(-4, 0), 0);
  assert.equal(clampToRange(150, 0, 100), 100);
  assert.equal(clampToRange(0, 1), 1);
  assert.equal(clampToRange(7.5, 0, 100), 7.5);
  assert.equal(clampToRange(NaN, 1), 1);
  assert.equal(clampToRange(-2), -2);
});

test('numberInputValue returns null for an emptied field and clamps typed values', () => {
  assert.equal(numberInputValue('', 1, 52), null);
  assert.equal(numberInputValue('  ', 0, 100), null);
  assert.equal(numberInputValue('12', 1, 52), 12);
  assert.equal(numberInputValue('-3', 1, 52), 1);
  assert.equal(numberInputValue('150', 0, 100), 100);
});

test('bufferRowNames uses labels and falls back to the row number when empty or shared', () => {
  assert.deepEqual(
    bufferRowNames([{ label: 'On-call' }, { label: '  ' }, { label: 'Buffer' }, { label: 'buffer ' }]),
    ['On-call', 'buffer 2', 'Buffer (buffer 3)', 'buffer (buffer 4)'],
  );
});

test('bufferRowNames keeps names unique when a label matches a generated name', () => {
  assert.deepEqual(bufferRowNames([{ label: 'buffer 2' }, { label: '' }]), ['buffer 2 (buffer 1)', 'buffer 2']);
  assert.deepEqual(
    bufferRowNames([{ label: 'A (buffer 3)' }, { label: 'x' }, { label: 'a' }, { label: 'A' }]),
    ['A (buffer 3) (buffer 1)', 'x', 'a (buffer 3) (buffer 3)', 'A (buffer 4)'],
  );
});

test('descopedTitle shows the full name and the estimate when set', () => {
  assert.equal(descopedTitle({ name: 'Customer billing export overhaul', estimateEM: 3 }), 'Customer billing export overhaul — 3 EM');
  assert.equal(descopedTitle({ name: 'Search', estimateEM: 1.25 }), 'Search — 1.25 EM');
  assert.equal(descopedTitle({ name: 'Search' }), 'Search');
  assert.equal(descopedTitle({ name: '  ' }), 'Untitled project');
});

test('estimate bar empty message asks for estimates once there are projects', () => {
  assert.equal(estimateEmptyMessage(true, true), 'No estimates yet. Set one on a project below.');
  assert.equal(estimateEmptyMessage(false, true), 'Set up the quarter to see capacity, then estimate projects.');
  assert.equal(estimateEmptyMessage(true, false), 'No estimates yet. Add projects below.');
  assert.equal(estimateEmptyMessage(false, false), 'Set up the quarter to see capacity, then add projects.');
});

test('milestoneWeeks skips milestone work in a person-week marked N/A', () => {
  const assignments = [
    { id: 'a1', personId: 'p1', weekId: 'it1:0', projectId: 'x', milestoneId: 'm1' },
    { id: 'a2', personId: 'p1', weekId: 'it1:1', projectId: 'x', milestoneId: 'm1' },
    { id: 'a3', personId: 'p1', weekId: 'it1:1', projectId: '__unavailable__' },
    { id: 'a4', personId: 'p2', weekId: 'it1:1', projectId: 'x', milestoneId: 'm2' },
    { id: 'a5', personId: 'p2', weekId: 'it1:1', projectId: 'y', milestoneId: 'm9' },
    { id: 'a6', personId: 'p2', weekId: 'it1:0', projectId: 'x' },
  ];
  assert.deepEqual(milestoneWeeks(assignments, 'x'), { m1: 1, m2: 1 });
  assert.deepEqual(milestoneWeeks(assignments, null), {});
});

test('quarterInputWarnings flags buffers over 100% and first-responder weeks over team weeks', () => {
  const quarter = { engineers: 3, weeksInQuarter: 13, firstResponderWeeks: 5, weeksPerEM: 4, buffers: [
    { id: 'b1', label: 'PTO', pct: 60 },
    { id: 'b2', label: 'Unplanned', pct: 40 },
  ] };
  assert.deepEqual(quarterInputWarnings(deriveCapacity(state({ quarter }))), { buffers: null, firstResponder: null });

  const over = deriveCapacity(state({ quarter: { ...quarter, firstResponderWeeks: 40, buffers: [...quarter.buffers, { id: 'b3', label: 'Typo', pct: 30 }] } }));
  assert.equal(over.capacityEM, 0);
  assert.deepEqual(quarterInputWarnings(over), {
    buffers: 'Buffers add up to more than 100%, so capacity is 0',
    firstResponder: "More than the team's 39 person-weeks, so capacity is 0",
  });

  assert.equal(quarterInputWarnings(deriveCapacity(state({ quarter: { ...quarter, firstResponderWeeks: 39 } }))).firstResponder, null);

  // Quarter-step engineers keep both decimals of their person-weeks (2.25 × 13 = 29.25).
  const quarterStep = { ...quarter, engineers: 2.25, firstResponderWeeks: 30 };
  assert.equal(
    quarterInputWarnings(deriveCapacity(state({ quarter: quarterStep }))).firstResponder,
    "More than the team's 29.25 person-weeks, so capacity is 0",
  );

  // A team of exactly 1 person-week gets the singular noun.
  const oneWeek = { ...quarter, engineers: 1, weeksInQuarter: 1, firstResponderWeeks: 2 };
  assert.equal(
    quarterInputWarnings(deriveCapacity(state({ quarter: oneWeek }))).firstResponder,
    "More than the team's 1 person-week, so capacity is 0",
  );
});

test('segment labels show only the parts that fit the segment in pixels', () => {
  // Issue #851's phone case: a 120 px bar, so 12.5% is 15 px and 10% is 12 px.
  assert.deepEqual(segmentLabelParts(12.5, 120, '1'), { number: false, name: false });
  assert.deepEqual(segmentLabelParts(10, 120, '0.5'), { number: false, name: false });
  // Room for the number but not for a readable name.
  assert.deepEqual(segmentLabelParts(25, 120, '2'), { number: true, name: false });
  // A wide desktop bar keeps the percentage limits it always had.
  assert.deepEqual(segmentLabelParts(5, 1000, '1'), { number: false, name: false });
  assert.deepEqual(segmentLabelParts(8, 1000, '1'), { number: true, name: false });
  assert.deepEqual(segmentLabelParts(12, 1000, '12.5'), { number: true, name: true });
  // Room the label gives up beside the capacity marker counts against it.
  assert.deepEqual(segmentLabelParts(15, 200, '2.5'), { number: true, name: false });
  assert.deepEqual(segmentLabelParts(15, 200, '2.5', 8), { number: false, name: false });
  // Nothing is drawn before the bar is measured.
  assert.deepEqual(segmentLabelParts(50, null, '1'), { number: false, name: false });
});

test('fmtGap never shows a non-zero gap as 0', () => {
  assert.equal(fmtGap(-0.00499), '<0.01');
  assert.equal(fmtGap(0.00499), '<0.01');
  const cap = deriveCapacity({
    title: '', people: [], iterations: [], assignments: [],
    projects: [
      { id: 'a', name: 'A', color: '#000', estimateEM: 3 },
      { id: 'b', name: 'B', color: '#000', estimateEM: 1.953 },
    ],
    quarter: { engineers: 2, weeksInQuarter: 12, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [{ id: 'x', label: 'x', pct: 10 }] },
  } as PlanState);
  assert.ok(cap.gap < 0 && cap.gap > -0.005);
  assert.equal(fmtGap(cap.gap), '<0.01');
  assert.equal(fmtGap(-0.05), '0.05');
  assert.equal(fmtGap(1.24), '1.24');
  assert.equal(fmtGap(1.244), '1.24');
  assert.equal(fmtGap(0), '0');
});

test('2.25 engineers × 12 weeks is 6.75 EM of capacity, and a 6.5 EM plan leaves 0.25', () => {
  const cap = deriveCapacity({
    title: '', people: [], iterations: [], assignments: [],
    projects: [{ id: 'a', name: 'A', color: '#000', estimateEM: 6.5 }],
    quarter: { engineers: 2.25, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  } as PlanState);
  assert.equal(fmtNum(cap.capacityEM, 2), '6.75');
  assert.equal(fmtGap(cap.gap), '0.25');
  assert.equal(fmtNum(16, 2), '16');
  assert.equal(fmtNum(14.4, 2), '14.4');
});
