import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isImeEnter, isPlainEscape } from '../src/ime.ts';

test('isImeEnter is true for keys that confirm an IME composition', () => {
  assert.equal(isImeEnter({ keyCode: 13, nativeEvent: { isComposing: true } }), true);
  assert.equal(isImeEnter({ keyCode: 229, nativeEvent: { isComposing: false } }), true);
});

test('isImeEnter is false for a plain Enter', () => {
  assert.equal(isImeEnter({ keyCode: 13, nativeEvent: { isComposing: false } }), false);
  assert.equal(isImeEnter({ keyCode: 13, nativeEvent: {} }), false);
});

test('isPlainEscape ignores an Escape that cancels an IME conversion', () => {
  assert.equal(isPlainEscape({ key: 'Escape', keyCode: 27, isComposing: true }), false);
  assert.equal(isPlainEscape({ key: 'Escape', keyCode: 229, isComposing: false }), false);
  assert.equal(isPlainEscape({ key: 'Escape', keyCode: 27, nativeEvent: { isComposing: true } }), false);
});

test('isPlainEscape is true for a plain Escape only', () => {
  assert.equal(isPlainEscape({ key: 'Escape', keyCode: 27, isComposing: false }), true);
  assert.equal(isPlainEscape({ key: 'Escape', keyCode: 27, nativeEvent: { isComposing: false } }), true);
  assert.equal(isPlainEscape({ key: 'Enter', keyCode: 13 }), false);
});
