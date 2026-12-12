import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesDiscreteField, MILESTONE_TEXT_FIELDS, PROJECT_TEXT_FIELDS, textEditChanged } from '../src/undoFields.ts';
import { syncGitHubMilestones } from '../src/milestones.ts';

const project = { id: 'p1', name: 'Alpha', color: '#fde68a', estimateEM: 2, driId: null as string | null, notes: 'x' };

test('a changed color, estimate, DRI or release date needs an undo step', () => {
  assert.equal(changesDiscreteField(project, { color: '#bfdbfe' }, PROJECT_TEXT_FIELDS), true);
  assert.equal(changesDiscreteField(project, { estimateEM: 3 }, PROJECT_TEXT_FIELDS), true);
  assert.equal(changesDiscreteField(project, { estimateEM: undefined }, PROJECT_TEXT_FIELDS), true);
  assert.equal(changesDiscreteField(project, { driId: 'u1' }, PROJECT_TEXT_FIELDS), true);
  assert.equal(changesDiscreteField<Record<string, unknown>>(project, { releaseDate: '2026-03-02' }, PROJECT_TEXT_FIELDS), true);
});

test('text fields and unchanged values need no undo step of their own', () => {
  assert.equal(changesDiscreteField(project, { name: 'Beta', notes: 'y' }, PROJECT_TEXT_FIELDS), false);
  assert.equal(changesDiscreteField<Record<string, unknown>>(project, { url: 'https://example.com' }, PROJECT_TEXT_FIELDS), false);
  assert.equal(changesDiscreteField(project, { color: '#fde68a', estimateEM: 2 }, PROJECT_TEXT_FIELDS), false);
});

test('unset and null count as the same value', () => {
  const noDri: { driId?: string | null } = {};
  assert.equal(changesDiscreteField(noDri, { driId: null }, PROJECT_TEXT_FIELDS), false);
  assert.equal(changesDiscreteField(project, { driId: undefined }, PROJECT_TEXT_FIELDS), false);
});

test('milestone names are text; ship dates are discrete', () => {
  const m: { id: string; name: string; releaseDate?: string } = { id: 'm1', name: 'M1' };
  assert.equal(changesDiscreteField(m, { name: 'M1: Beta' }, MILESTONE_TEXT_FIELDS), false);
  assert.equal(changesDiscreteField(m, { releaseDate: '2026-03-02' }, MILESTONE_TEXT_FIELDS), true);
  assert.equal(changesDiscreteField(undefined, { releaseDate: '2026-03-02' }, MILESTONE_TEXT_FIELDS), false);
});

test('a milestone sync applied to both the text snapshot and the plan is not a text edit', () => {
  const found = [{ name: 'M1', url: 'https://github.com/o/r/issues/2' }];
  let n = 0;
  const ids = new Map<string, string>();
  const makeId = (url: string) => ids.get(url) ?? (ids.set(url, `m${++n}`), `m${n}`);
  const sync = (p: typeof project) => ({ ...p, milestones: syncGitHubMilestones(undefined, found, makeId) });
  const snapshot = { projects: [sync(project)] };
  const current = { projects: [sync(project)] };
  assert.notEqual(snapshot, current);
  assert.equal(textEditChanged(snapshot, current), false);
  assert.equal(textEditChanged(snapshot, { projects: [{ ...sync(project), name: 'Beta' }] }), true);
});
