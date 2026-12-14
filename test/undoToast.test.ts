import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUndoToast, removedBufferMessage, removedIterationMessage, toastName } from '../src/undoToast.ts';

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

test('removed iteration toast names its position like the Remove button', () => {
  const iterations = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(removedIterationMessage(iterations, 'a'), 'Removed iteration 1');
  assert.equal(removedIterationMessage(iterations, 'c'), 'Removed iteration 3');
  assert.equal(removedIterationMessage(iterations, 'missing'), 'Removed iteration');
});
