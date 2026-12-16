import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearedStatus, movedMessage, repeatSafeStatus } from '../src/moveAnnouncement.ts';

test('movedMessage gives the one-based position out of the total', () => {
  assert.equal(movedMessage('Beta', 0, 3), 'Beta moved to 1 of 3');
  assert.equal(movedMessage('Bob', 2, 3), 'Bob moved to 3 of 3');
});

test('repeatSafeStatus changes the text when the same message repeats', () => {
  const first = repeatSafeStatus('', 'Bob moved to 2 of 3');
  assert.equal(first, 'Bob moved to 2 of 3');
  const second = repeatSafeStatus(first, 'Bob moved to 2 of 3');
  assert.notEqual(second, first);
  assert.equal(second.trim(), 'Bob moved to 2 of 3');
  assert.equal(repeatSafeStatus(second, 'Bob moved to 2 of 3'), first);
  assert.equal(repeatSafeStatus(second, 'Ann moved to 1 of 3'), 'Ann moved to 1 of 3');
});

test('clearedStatus clears only the message that no longer applies', () => {
  assert.equal(clearedStatus('Offline', 'Offline'), '');
  assert.equal(clearedStatus(repeatSafeStatus('Offline', 'Offline'), 'Offline'), '');
  assert.equal(clearedStatus('Removed Bob. Undo available.', 'Offline'), 'Removed Bob. Undo available.');
});
