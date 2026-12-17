import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserPlatform, copyShortcut, isApplePlatform, isTextEntryTarget, shortcutKey, undoShortcuts } from '../src/shortcuts.ts';

test('isApplePlatform recognizes Apple platforms only', () => {
  for (const p of ['MacIntel', 'macOS', 'iPhone', 'iPad']) assert.equal(isApplePlatform(p), true, p);
  for (const p of ['Win32', 'Windows', 'Linux x86_64', 'Linux', 'Chrome OS', '', undefined, null]) {
    assert.equal(isApplePlatform(p), false, String(p));
  }
});

function withNavigator(nav: unknown, fn: () => void) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  if (nav === undefined) delete (globalThis as { navigator?: unknown }).navigator;
  else Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  try {
    fn();
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
}

test('browserPlatform is empty without a navigator', () => {
  withNavigator(undefined, () => assert.equal(browserPlatform(), ''));
});

test('browserPlatform prefers userAgentData.platform and falls back to navigator.platform', () => {
  withNavigator({ userAgentData: { platform: 'macOS' }, platform: 'Win32' }, () => assert.equal(browserPlatform(), 'macOS'));
  withNavigator({ userAgentData: { platform: '' }, platform: 'MacIntel' }, () => assert.equal(browserPlatform(), 'MacIntel'));
  withNavigator({ platform: 'Linux x86_64' }, () => assert.equal(browserPlatform(), 'Linux x86_64'));
  withNavigator({}, () => assert.equal(browserPlatform(), ''));
});

test('undoShortcuts shows ⌘ on Apple and Ctrl elsewhere', () => {
  assert.deepEqual(undoShortcuts(true), {
    undoTitle: 'Undo (⌘Z)', redoTitle: 'Redo (⇧⌘Z)', undoKeys: 'Meta+Z', redoKeys: 'Meta+Shift+Z',
  });
  assert.deepEqual(undoShortcuts(false), {
    undoTitle: 'Undo (Ctrl+Z)', redoTitle: 'Redo (Ctrl+Y)', undoKeys: 'Control+Z', redoKeys: 'Control+Y Control+Shift+Z',
  });
});

test('copyShortcut shows ⌘C on Apple and Ctrl+C elsewhere', () => {
  assert.equal(copyShortcut(true), '⌘C');
  assert.equal(copyShortcut(false), 'Ctrl+C');
});

test('shortcutKey uses the typed Latin letter, else the physical key', () => {
  assert.equal(shortcutKey({ key: 'z', code: 'KeyZ' }), 'z');
  assert.equal(shortcutKey({ key: 'Z', code: 'KeyZ' }), 'z');
  // AZERTY: the typed letter wins over the physical position.
  assert.equal(shortcutKey({ key: 'z', code: 'KeyW' }), 'z');
  assert.equal(shortcutKey({ key: 'w', code: 'KeyZ' }), 'w');
  // Russian, Greek, Hebrew.
  assert.equal(shortcutKey({ key: 'я', code: 'KeyZ' }), 'z');
  assert.equal(shortcutKey({ key: 'Я', code: 'KeyZ' }), 'z');
  assert.equal(shortcutKey({ key: 'н', code: 'KeyY' }), 'y');
  assert.equal(shortcutKey({ key: 'ζ', code: 'KeyZ' }), 'z');
  assert.equal(shortcutKey({ key: 'ז', code: 'KeyZ' }), 'z');
  assert.equal(shortcutKey({ key: 'Enter', code: 'Enter' }), 'enter');
});

test('isTextEntryTarget skips only fields that take text', () => {
  for (const type of ['text', 'number', 'date', 'search', 'url', 'email', 'password', undefined]) {
    assert.equal(isTextEntryTarget({ tagName: 'INPUT', type }), true, String(type));
  }
  for (const type of ['checkbox', 'radio', 'range', 'button', 'submit', 'color', 'file']) {
    assert.equal(isTextEntryTarget({ tagName: 'INPUT', type }), false, type);
  }
  assert.equal(isTextEntryTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTextEntryTarget({ tagName: 'SELECT' }), true);
  assert.equal(isTextEntryTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTextEntryTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isTextEntryTarget({ tagName: 'DIV' }), false);
  assert.equal(isTextEntryTarget(null), false);
});
