import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignmentLabel, cellLabel } from '../src/cellLabel.ts';

test('assignmentLabel names sentinels like their chips and projects with their milestone', () => {
  assert.equal(assignmentLabel({ id: '__pto__', name: 'PTO' }), 'PTO');
  assert.equal(assignmentLabel({ id: '__fr__', name: 'First responder' }), 'First responder duty');
  assert.equal(assignmentLabel({ id: '__unavailable__', name: 'N/A' }), 'Not available');
  assert.equal(assignmentLabel({ id: 'b', name: 'Beta' }, { name: 'M1' }), 'Beta · M1');
  assert.equal(assignmentLabel({ id: 'b', name: ' ' }, { name: '' }), 'Untitled project · Untitled milestone');
});

test('cellLabel lists an occupied cell’s assignments before the action', () => {
  const where = 'Bob, week of Mar 2';
  assert.equal(cellLabel(where, [], false), 'Add a project for Bob, week of Mar 2');
  assert.equal(cellLabel(where, ['Beta · M1', 'PTO'], false), 'Bob, week of Mar 2: Beta · M1, PTO. Add a project');
  assert.equal(cellLabel(where, ['Not available'], true), 'Not on the team: Bob, week of Mar 2');
});
