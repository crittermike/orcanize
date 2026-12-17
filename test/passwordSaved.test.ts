import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordSavedMessage } from '../src/passwordSaved.ts';

test('passwordSavedMessage names what the password dialog did', () => {
  assert.equal(passwordSavedMessage('set'), 'Password set');
  assert.equal(passwordSavedMessage('change'), 'Password changed');
  assert.equal(passwordSavedMessage('remove'), 'Password removed');
});
