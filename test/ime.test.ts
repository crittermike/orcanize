import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isImeEnter } from '../src/ime.ts';

test('isImeEnter is true for keys that confirm an IME composition', () => {
  assert.equal(isImeEnter({ keyCode: 13, nativeEvent: { isComposing: true } }), true);
  assert.equal(isImeEnter({ keyCode: 229, nativeEvent: { isComposing: false } }), true);
});

test('isImeEnter is false for a plain Enter', () => {
  assert.equal(isImeEnter({ keyCode: 13, nativeEvent: { isComposing: false } }), false);
  assert.equal(isImeEnter({ keyCode: 13, nativeEvent: {} }), false);
});
