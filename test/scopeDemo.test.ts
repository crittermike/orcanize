import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeScope, type GitHubIssueRef, type ScopeTracking } from '../src/scope.ts';
import { demoScope, isDemoIssue } from '../src/scopeDemo.ts';

const NOW = Date.parse('2026-10-21T15:00:00Z');
const DAY = 86_400_000;
const ref = (number: number, owner = 'acme-demo'): GitHubIssueRef =>
  ({ owner, repo: 'invoice-exports', number, url: `https://github.com/${owner}/invoice-exports/issues/${number}` });

function ready(number: number, scenario: Parameters<typeof demoScope>[1]): ScopeTracking {
  const load = demoScope(ref(number), scenario, NOW);
  assert.equal(load.status, 'ready');
  return (load as Extract<typeof load, { status: 'ready' }>).tracking;
}

test('demoScope: unreadable scenario', () => {
  assert.equal(demoScope(ref(700), 'unreadable', NOW).status, 'unreadable');
});

test('demoScope: empty scenario has one snapshot with no issues', () => {
  const t = ready(700, 'empty');
  assert.equal(t.snapshots.length, 1);
  assert.deepEqual(t.snapshots[0].issues, []);
});

test('demoScope: normal epic breaks down into Batch milestones #701–#706', () => {
  const t = ready(700, 'normal');
  assert.equal(t.root.number, 700);
  assert.equal(t.reference, undefined);
  const a = analyzeScope(t);
  assert.equal(a.hasBreakdown, true);
  assert.deepEqual(a.views.map(v => v.issue?.number), [701, 702, 703, 704, 705, 706]);
  assert.ok(a.views.every(v => v.issue?.issueType === 'Batch'));
});

test('demoScope: normal milestone roots at the milestone and excludes itself from reference', () => {
  const t = ready(703, 'normal');
  assert.equal(t.root.number, 703);
  assert.equal(t.root.id, 'demo-703');
  assert.ok(t.reference && t.reference.length > 0);
  assert.ok(t.reference.every(r => r.number !== 703));
});

test('demoScope: stale scenario drops recent snapshots and reports a refresh error', () => {
  const t = ready(700, 'stale');
  assert.ok(t.snapshots.length > 0);
  assert.ok(t.snapshots.every(s => Date.parse(s.observedAt) <= NOW - 3 * DAY));
  assert.ok(t.refreshError);
  assert.ok(ready(700, 'normal').snapshots.some(s => Date.parse(s.observedAt) > NOW - 3 * DAY));
});

test('isDemoIssue: only the acme-demo owner, any case', () => {
  assert.equal(isDemoIssue(ref(1)), true);
  assert.equal(isDemoIssue(ref(1, 'ACME-Demo')), true);
  assert.equal(isDemoIssue(ref(1, 'crittermike')), false);
});
