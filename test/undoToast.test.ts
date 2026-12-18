import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addedPastIterationMessage, canUndoToast, duplicatedIterationMessage, removedBufferMessage, removedIterationMessage, removedMilestoneMessage, toastName } from '../src/undoToast.ts';

test('toast can undo while its checkpoint is the newest undo entry', () => {
  const before = { people: ['Alice', 'Bob'] };
  const stack = [{ people: [] }, before];
  assert.equal(canUndoToast(stack, { id: 1, message: 'Removed Alice', checkpoint: before }), true);
});

test('toast cannot undo once a later edit, undo, or nothing is on top', () => {
  const before = { people: ['Alice', 'Bob'] };
  const toast = { id: 1, message: 'Removed Alice', checkpoint: before };
  assert.equal(canUndoToast([before, { people: ['Bob'] }], toast), false);
  assert.equal(canUndoToast([], toast), false);
  assert.equal(canUndoToast([before], null), false);
});

test('toast names fall back on blank names and keep real ones', () => {
  assert.equal(toastName('', 'person'), 'person');
  assert.equal(toastName('   ', 'Untitled project'), 'Untitled project');
  assert.equal(toastName(undefined, 'person'), 'person');
  assert.equal(toastName('Alice', 'person'), 'Alice');
});

test('removed buffer toast names the buffer and reads well when its label is blank', () => {
  assert.equal(removedBufferMessage('Vacation'), 'Removed buffer "Vacation"');
  assert.equal(removedBufferMessage('  On-call  '), 'Removed buffer "On-call"');
  assert.equal(removedBufferMessage(''), 'Removed buffer');
  assert.equal(removedBufferMessage(undefined), 'Removed buffer');
});

test('removed milestone toast says a milestone was removed', () => {
  assert.equal(removedMilestoneMessage('M1'), 'Removed milestone "M1"');
  assert.equal(removedMilestoneMessage('  Beta  '), 'Removed milestone "Beta"');
  assert.equal(removedMilestoneMessage('   '), 'Removed milestone');
  assert.equal(removedMilestoneMessage(''), 'Removed milestone');
  assert.equal(removedMilestoneMessage(undefined), 'Removed milestone');
});

test('removed iteration toast names its position like the Remove button', () => {
  const iterations = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(removedIterationMessage(iterations, 'a'), 'Removed iteration 1');
  assert.equal(removedIterationMessage(iterations, 'c'), 'Removed iteration 3');
  assert.equal(removedIterationMessage(iterations, 'missing'), 'Removed iteration');
});

test('duplicated iteration toast names the source and where the copy went', () => {
  const iterations = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(duplicatedIterationMessage(iterations, 'a'), 'Duplicated iteration 1 as iteration 4');
  assert.equal(duplicatedIterationMessage(iterations, 'c'), 'Duplicated iteration 3 as iteration 4');
  assert.equal(duplicatedIterationMessage(iterations, 'missing'), 'Duplicated iteration as iteration 4');
});

test('added past iteration toast names it iteration 1 and says when it starts', () => {
  const now = new Date(2027, 0, 15);
  assert.equal(addedPastIterationMessage('2027-03-01', now), 'Added iteration 1 (starts Mar 1)');
  assert.equal(addedPastIterationMessage('2026-12-28', now), 'Added iteration 1 (starts Dec 28, 2026)');
  assert.equal(addedPastIterationMessage('0050-12-27', now), 'Added iteration 1 (starts Dec 27, 50)');
  assert.equal(addedPastIterationMessage('not-a-date', now), 'Added iteration 1');
  assert.equal(addedPastIterationMessage('2027-02-30', now), 'Added iteration 1');
});
