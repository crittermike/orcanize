import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COLLAPSED_ITERATIONS_KEY,
  collapsedIdsIn,
  hasCollapsedEntry,
  renameCollapsedEntry,
  renameCollapsedIterations,
} from '../src/collapsedIterations.ts';

test('renameCollapsedEntry moves the old slug entry to the new slug', () => {
  const raw = JSON.stringify({ old: ['a', 'b'], other: ['c'] });
  assert.deepEqual(JSON.parse(renameCollapsedEntry(raw, 'old', 'new')!), { other: ['c'], new: ['a', 'b'] });
});

test('renameCollapsedEntry keeps an existing new slug entry and drops the old one', () => {
  const raw = JSON.stringify({ old: ['a'], new: ['z'] });
  assert.deepEqual(JSON.parse(renameCollapsedEntry(raw, 'old', 'new')!), { new: ['z'] });
});

test('renameCollapsedEntry moves an empty list, so auto-collapse stays off', () => {
  assert.deepEqual(JSON.parse(renameCollapsedEntry('{"old":[]}', 'old', 'new')!), { new: [] });
});

test('renameCollapsedEntry changes nothing without an old entry or with bad storage', () => {
  assert.equal(renameCollapsedEntry(null, 'old', 'new'), null);
  assert.equal(renameCollapsedEntry('{"other":[]}', 'old', 'new'), null);
  assert.equal(renameCollapsedEntry('not json', 'old', 'new'), null);
  assert.equal(renameCollapsedEntry('["old"]', 'old', 'new'), null);
  assert.equal(renameCollapsedEntry('{"old":[]}', 'old', 'old'), null);
});

test('renameCollapsedIterations rewrites localStorage and ignores storage errors', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const values = new Map([[COLLAPSED_ITERATIONS_KEY, JSON.stringify({ old: ['a'] })]]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) },
  });
  renameCollapsedIterations('old', 'new');
  assert.deepEqual(JSON.parse(values.get(COLLAPSED_ITERATIONS_KEY)!), { new: ['a'] });

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => { throw new Error('blocked'); }, setItem: () => {} },
  });
  assert.doesNotThrow(() => renameCollapsedIterations('new', 'newer'));
});

test('hasCollapsedEntry finds only an own entry, even for the constructor slug', () => {
  assert.equal(hasCollapsedEntry('{"other":[]}', 'constructor'), false);
  assert.equal(hasCollapsedEntry('{"other":[]}', 'tostring'), false);
  assert.equal(hasCollapsedEntry('{"constructor":[]}', 'constructor'), true);
  assert.equal(hasCollapsedEntry('{"plan":[]}', 'plan'), true);
  assert.equal(hasCollapsedEntry(null, 'plan'), false);
  assert.equal(hasCollapsedEntry('not json', 'plan'), false);
  assert.equal(hasCollapsedEntry('["plan"]', 'plan'), false);
});

test('collapsedIdsIn reads the slug entry, keeping only string ids', () => {
  assert.deepEqual([...collapsedIdsIn('{"plan":["a",1,"b"]}', 'plan')], ['a', 'b']);
  assert.deepEqual([...collapsedIdsIn('{"other":["a"]}', 'constructor')], []);
  assert.deepEqual([...collapsedIdsIn('{"constructor":["a"]}', 'constructor')], ['a']);
  assert.deepEqual([...collapsedIdsIn('{"plan":"a"}', 'plan')], []);
  assert.deepEqual([...collapsedIdsIn(null, 'plan')], []);
});
