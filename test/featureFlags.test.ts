import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFlagEnabled } from '../src/featureFlags.ts';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

test('flags are off by default and on only when stored as "1"', () => {
  const s = memoryStorage();
  assert.equal(isFlagEnabled('open-weeks', '', s), false);
  s.setItem('ff:open-weeks', '0');
  assert.equal(isFlagEnabled('open-weeks', '', s), false);
  s.setItem('ff:open-weeks', '1');
  assert.equal(isFlagEnabled('open-weeks', '', s), true);
});

test('?ff=<name> turns the flag on and remembers it', () => {
  const s = memoryStorage();
  assert.equal(isFlagEnabled('open-weeks', '?ff=other,open-weeks', s), true);
  assert.equal(isFlagEnabled('open-weeks', '', s), true);
  assert.equal(isFlagEnabled('other-flag', '?ff=open-weeks', s), false);
});
