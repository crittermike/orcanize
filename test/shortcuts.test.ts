import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyShortcut, isApplePlatform, undoShortcuts } from '../src/shortcuts.ts';

test('isApplePlatform recognizes Apple platforms only', () => {
  for (const p of ['MacIntel', 'macOS', 'iPhone', 'iPad']) assert.equal(isApplePlatform(p), true, p);
  for (const p of ['Win32', 'Windows', 'Linux x86_64', 'Linux', 'Chrome OS', '', undefined, null]) {
    assert.equal(isApplePlatform(p), false, String(p));
  }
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
