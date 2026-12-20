import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearPendingDeletion, confirmsDelete, deletedPlanMessage, deleteMismatchMessage, deletePlanErrorMessage, deletePlanPrompt, notePendingDeletion, pendingDeletionMessage } from '../src/deletePlan.ts';

test('deletePlanPrompt names the slug to type and warns it affects everyone and is permanent', () => {
  const message = deletePlanPrompt('q4-orca');
  assert.match(message, /q4-orca/);
  assert.match(message, /everyone with the link/);
  assert.match(message, /can't be undone/);
});

test('confirmsDelete accepts only the slug, ignoring surrounding spaces and case', () => {
  assert.equal(confirmsDelete('q4-orca', 'q4-orca'), true);
  assert.equal(confirmsDelete('  Q4-Orca \n', 'q4-orca'), true);
  assert.equal(confirmsDelete(null, 'q4-orca'), false);
  assert.equal(confirmsDelete('', 'q4-orca'), false);
  assert.equal(confirmsDelete('q4', 'q4-orca'), false);
  assert.equal(confirmsDelete('/q4-orca', 'q4-orca'), false);
});

test('deleteMismatchMessage says nothing was deleted', () => {
  assert.equal(deleteMismatchMessage('q4-orca'), "That doesn't match q4-orca, so the plan wasn't deleted.");
});

test('deletePlanErrorMessage explains a stale password apart from other failures', () => {
  assert.match(deletePlanErrorMessage('auth_required'), /password/);
  assert.match(deletePlanErrorMessage('unknown'), /try again/);
  assert.match(deletePlanErrorMessage('changed'), /nothing was deleted/);
});

test('deletedPlanMessage names the deleted plan, or "Untitled plan" when its name is blank', () => {
  assert.equal(deletedPlanMessage('Q4 Orca'), 'Deleted Q4 Orca');
  assert.equal(deletedPlanMessage('  '), 'Deleted Untitled plan');
});

test('a pending deletion is offered to Home until cleared, and only briefly', () => {
  clearPendingDeletion();
  assert.equal(pendingDeletionMessage(), null);
  notePendingDeletion('Q4 Orca', 1_000);
  assert.equal(pendingDeletionMessage(1_000), 'Deleted Q4 Orca');
  assert.equal(pendingDeletionMessage(11_000), 'Deleted Q4 Orca');
  assert.equal(pendingDeletionMessage(11_001), null);
  clearPendingDeletion();
  assert.equal(pendingDeletionMessage(1_000), null);
});
