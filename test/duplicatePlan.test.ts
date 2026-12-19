import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicatePlanName, duplicatePlanState } from '../src/duplicatePlan.ts';
import { MAX_PLAN_NAME_LENGTH } from '../src/planName.ts';
import type { PlanState } from '../src/types.ts';

const source = (): PlanState => ({
  title: 'Q3',
  people: [{ id: 'p1', name: 'Ada' }],
  projects: [{
    id: 'x', name: 'Exports', color: 'blue', driId: 'p1', url: 'https://github.com/o/r/issues/1',
    estimateEM: 3, priority: 1, descoped: true, notes: 'n', releaseDate: '2026-09-30',
    milestones: [{ id: 'm1', name: 'M1', releaseDate: '2026-08-15', github: true }],
  }],
  iterations: [{ id: 'i1', startDate: '2026-08-17', goal: 'a' }],
  assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' }],
  weekNotes: { 'i1:0': 'note' },
  quarter: { engineers: 4, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [{ id: 'b', label: 'Bugs', pct: 10 }] },
});

test('duplicatePlanState copies everything but the title, sharing no objects with the original', () => {
  const s = source();
  const copy = duplicatePlanState(s, 'Q3 (copy)');
  assert.deepEqual(copy, { ...source(), title: 'Q3 (copy)' });
  copy.projects[0].milestones![0].name = 'changed';
  copy.assignments[0].weekId = 'i1:1';
  copy.weekNotes!['i1:0'] = 'changed';
  copy.quarter!.buffers[0].pct = 50;
  assert.deepEqual(s, source());
});

test('duplicatePlanName adds one " (copy)" within the name limit', () => {
  assert.equal(duplicatePlanName('  Q3 '), 'Q3 (copy)');
  assert.equal(duplicatePlanName(''), 'Untitled plan (copy)');
  assert.equal(duplicatePlanName('Q3 (copy)'), 'Q3 (copy)');
  assert.equal(duplicatePlanName('Q3 (Copy) (copy)'), 'Q3 (copy)');
  assert.equal(duplicatePlanName('Q3 (next)'), 'Q3 (next) (copy)');
  const long = duplicatePlanName('x'.repeat(250));
  assert.equal(long.length, MAX_PLAN_NAME_LENGTH);
  assert.ok(long.endsWith('x (copy)'));
  assert.equal(duplicatePlanName('a'.repeat(192) + '😀'), 'a'.repeat(192) + ' (copy)');
});
