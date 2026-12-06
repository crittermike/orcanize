import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enableFlagsFromSearch, featureEnabled } from '../src/featureFlags.ts';

test('?ff= turns flags on for this browser; other flags stay off', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  assert.equal(featureEnabled('next-quarter'), false);
  enableFlagsFromSearch('?milestone=3');
  assert.equal(featureEnabled('next-quarter'), false);
  enableFlagsFromSearch('?ff=next-quarter,%20other');
  assert.equal(featureEnabled('next-quarter'), true);
  assert.equal(featureEnabled('other'), true);
  assert.equal(featureEnabled('unset'), false);
});
