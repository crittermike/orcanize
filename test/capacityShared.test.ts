import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveCapacity, fmtNum, sortByPriority, WEEKS_PER_EM } from '../src/capacityShared.ts';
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

test('fmtNum honors a custom maxDecimals', () => {
  assert.equal(fmtNum(1.234, 2), '1.23');
  assert.equal(fmtNum(1.6, 0), '2');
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

test('sortByPriority does not mutate its input', () => {
  const all = [proj('a', 3), proj('b', 1)];
  const active = [...all];

  sortByPriority(active, all);
  assert.deepEqual(active.map(p => p.id), ['a', 'b']);
});
