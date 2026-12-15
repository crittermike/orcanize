import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DARK_MODE_KEY, applyDarkMode, readDarkMode } from '../src/darkMode.ts';

const storageWith = (value: string | null) => ({ getItem: (key: string) => (key === DARK_MODE_KEY ? value : null) });

test('reads the saved dark mode preference', () => {
  assert.equal(readDarkMode(storageWith('1')), true);
  assert.equal(readDarkMode(storageWith('0')), false);
  assert.equal(readDarkMode(storageWith(null)), false);
});

test('treats unreadable or missing storage as light mode', () => {
  assert.equal(readDarkMode({ getItem: () => { throw new Error('blocked'); } }), false);
  assert.equal(readDarkMode(undefined), false);
});

test('adds and removes the dark class on the root element', () => {
  const classes = new Set<string>();
  const root = { classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); return on; } } } as unknown as Element;
  applyDarkMode(root, true);
  assert.ok(classes.has('dark'));
  applyDarkMode(root, false);
  assert.ok(!classes.has('dark'));
});
