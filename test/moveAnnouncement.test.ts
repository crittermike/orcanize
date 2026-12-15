import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedMessage } from '../src/moveAnnouncement.ts';

test('movedMessage gives the one-based position out of the total', () => {
  assert.equal(movedMessage('Beta', 0, 3), 'Beta moved to 1 of 3');
  assert.equal(movedMessage('Bob', 2, 3), 'Bob moved to 3 of 3');
});
