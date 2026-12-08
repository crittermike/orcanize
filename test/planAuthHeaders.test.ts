import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// src/ imports siblings without an extension, as Vite allows; Node needs `.ts`.
registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      try { return next(`${specifier}.ts`, context); } catch { /* fall through */ }
    }
    return next(specifier, context);
  },
});

const { planAuthHeaders, renamedSlugFromClose } = await import('../src/usePlan.ts');

const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function stubStorage(getItem: (key: string) => string | null) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem } });
}

function withTokens(tokens: Record<string, string>) {
  stubStorage((key) => tokens[key] ?? null);
}

afterEach(() => {
  if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

test('sends the saved token for the slug as a bearer header', () => {
  withTokens({ 'plan-token:team': 'abc123' });
  assert.deepEqual(planAuthHeaders('team'), { Authorization: 'Bearer abc123' });
});

test('sends no header without a saved token', () => {
  withTokens({});
  assert.deepEqual(planAuthHeaders('team'), {});
});

test('ignores a token saved for a different slug', () => {
  withTokens({ 'plan-token:other': 'abc123', team: 'abc123' });
  assert.deepEqual(planAuthHeaders('team'), {});
});

test('sends no header for an empty saved token', () => {
  withTokens({ 'plan-token:team': '' });
  assert.deepEqual(planAuthHeaders('team'), {});
});

test('sends no header when storage throws', () => {
  stubStorage(() => { throw new Error('storage disabled'); });
  assert.deepEqual(planAuthHeaders('team'), {});
});

test('reads the new slug from a rename close and nothing from other closes', () => {
  assert.equal(renamedSlugFromClose(4404, 'plan_renamed:new-plan'), 'new-plan');
  assert.equal(renamedSlugFromClose(4404, 'plan_renamed'), null);
  assert.equal(renamedSlugFromClose(4404, 'plan_deleted'), null);
  assert.equal(renamedSlugFromClose(4404, 'plan_renamed:../evil'), null);
  assert.equal(renamedSlugFromClose(1006, 'plan_renamed:new-plan'), null);
});
