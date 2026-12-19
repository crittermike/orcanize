import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetPlanId, knownPlanId, notePlanId, renamePlanId } from '../src/planIds.ts';

function withStorage(run: (values: Map<string, string>) => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) },
  });
  try {
    run(values);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}

test('records the plan id last seen at a slug, including a slug like constructor', () => {
  withStorage(() => {
    assert.equal(knownPlanId('constructor'), null);
    notePlanId('alpha', 'id-1');
    notePlanId('alpha', 'id-2');
    assert.equal(knownPlanId('alpha'), 'id-2');
  });
});

test('follows a rename and forgets a slug only while it names the given id', () => {
  withStorage(() => {
    notePlanId('alpha', 'id-1');
    renamePlanId('alpha', 'beta', 'id-1');
    assert.equal(knownPlanId('alpha'), null);
    assert.equal(knownPlanId('beta'), 'id-1');
    forgetPlanId('beta', 'id-2');
    assert.equal(knownPlanId('beta'), 'id-1');
    forgetPlanId('beta', 'id-1');
    assert.equal(knownPlanId('beta'), null);
  });
});

test('a late rename leaves a replacement recorded at the old slug alone', () => {
  withStorage(() => {
    notePlanId('alpha', 'id-2');
    renamePlanId('alpha', 'beta', 'id-1');
    assert.equal(knownPlanId('alpha'), 'id-2');
    assert.equal(knownPlanId('beta'), 'id-1');
  });
});

test('ignores a malformed stored value', () => {
  withStorage(values => {
    values.set('plan-ids-v1', '[1,2]');
    assert.equal(knownPlanId('0'), null);
    values.set('plan-ids-v1', '{"a":3,"b":"id-b"}');
    assert.equal(knownPlanId('a'), null);
    assert.equal(knownPlanId('b'), 'id-b');
  });
});
