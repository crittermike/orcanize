import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeIterationAssignments } from '../src/collapsedSummary.ts';

const a = (id: string, weekId: string, projectId: string, personId = 'alice', milestoneId?: string) =>
  ({ id, personId, weekId, projectId, ...(milestoneId ? { milestoneId } : {}) });

test('counts each week a person works on a project in the iteration', () => {
  const summary = summarizeIterationAssignments(
    [a('1', 'it1:0', 'A', 'alice', 'm1'), a('2', 'it1:1', 'A'), a('3', 'it2:0', 'A'), a('4', 'it1:0', 'A', 'bob')],
    'alice',
    'it1',
  );
  assert.deepEqual(summary, [{ projectId: 'A', weeks: 2, milestoneIds: ['m1'] }]);
});

test('a week marked N/A counts only the N/A entry, like the expanded chart', () => {
  const summary = summarizeIterationAssignments(
    [a('1', 'it1:0', 'A', 'alice', 'm1'), a('2', 'it1:1', 'A'), a('3', 'it1:0', '__unavailable__'), a('4', 'it1:0', 'B')],
    'alice',
    'it1',
  );
  assert.deepEqual(summary, [
    { projectId: 'A', weeks: 1, milestoneIds: [] },
    { projectId: '__unavailable__', weeks: 1, milestoneIds: [] },
  ]);
});

test('another person marked N/A does not hide this person’s work', () => {
  const summary = summarizeIterationAssignments(
    [a('1', 'it1:0', 'A'), a('2', 'it1:0', '__unavailable__', 'bob')],
    'alice',
    'it1',
  );
  assert.deepEqual(summary, [{ projectId: 'A', weeks: 1, milestoneIds: [] }]);
});
