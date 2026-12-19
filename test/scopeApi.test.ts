import { test } from 'node:test';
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

// The module fetches /api/config when it loads.
globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch;
const { lastScope, storeScope, onScopeStored, replacesStoredScope, scopePollStep, polledScope } = await import('../src/scopeApi.ts');
type ScopeResponse = Parameters<typeof storeScope>[2];

const unreadable = (at: string): ScopeResponse => ({ status: 'unreadable', at });
const URL_A = 'https://github.com/o/r/issues/1';
const URL_B = 'https://github.com/o/r/issues/2';

test('lastScope is undefined until a response is stored', () => {
  assert.equal(lastScope('empty-plan', URL_A), undefined);
  const res = unreadable('2026-01-01T00:00:00Z');
  storeScope('empty-plan', URL_A, res);
  assert.equal(lastScope('empty-plan', URL_A), res);
});

test('responses are keyed by both slug and URL', () => {
  const res = unreadable('2026-01-02T00:00:00Z');
  storeScope('plan-a', URL_A, res);
  assert.equal(lastScope('plan-b', URL_A), undefined);
  assert.equal(lastScope('plan-a', URL_B), undefined);
  assert.equal(lastScope('plan-a', URL_A), res);
});

test('a second store for the same key replaces the first', () => {
  const first = unreadable('2026-01-03T00:00:00Z');
  const second: ScopeResponse = { status: 'error', message: 'nope', code: 503 };
  storeScope('plan-c', URL_A, first);
  storeScope('plan-c', URL_A, second);
  assert.equal(lastScope('plan-c', URL_A), second);
});

test('listeners run once per store and stop after unsubscribing', () => {
  let a = 0;
  let b = 0;
  const offA = onScopeStored(() => a++);
  const offB = onScopeStored(() => b++);
  storeScope('plan-d', URL_A, unreadable('2026-01-04T00:00:00Z'));
  assert.deepEqual([a, b], [1, 1]);
  offA();
  storeScope('plan-d', URL_B, unreadable('2026-01-05T00:00:00Z'));
  assert.deepEqual([a, b], [1, 2]);
  offB();
  storeScope('plan-d', URL_A, unreadable('2026-01-06T00:00:00Z'));
  assert.deepEqual([a, b], [1, 2]);
});

const { scopeSourceFor } = await import('../src/scopeApi.ts');
const ISSUE = 'https://github.com/Acme/Repo/issues/7';
const on = (repos: string[]) => ({ enabled: true, repos });

test('scopeSourceFor ignores URLs that are not GitHub issues', () => {
  assert.equal(scopeSourceFor(undefined, on([])), null);
  assert.equal(scopeSourceFor('https://example.com/acme/repo/issues/7', on([])), null);
  assert.equal(scopeSourceFor('https://github.com/acme/repo/pull/7', on([])), null);
});

test('scopeSourceFor returns null when GitHub access is unknown or off', () => {
  assert.equal(scopeSourceFor(ISSUE, null), null);
  assert.equal(scopeSourceFor(ISSUE, { enabled: false, repos: [] }), null);
});

test('scopeSourceFor reads any repo when the allowlist is empty', () => {
  const src = scopeSourceFor(ISSUE, on([]));
  assert.equal(src?.source, 'github');
  assert.equal(src?.issue.number, 7);
});

test('scopeSourceFor matches the allowlist case-insensitively and rejects other repos', () => {
  assert.equal(scopeSourceFor(ISSUE, on(['acme/repo']))?.source, 'github');
  assert.equal(scopeSourceFor('https://github.com/acme/repo/issues/7', on(['other/repo', 'acme/repo']))?.source, 'github');
  assert.equal(scopeSourceFor(ISSUE, on(['acme/other'])), null);
});

test('replacesStoredScope keeps stored ready scope over a polled error', () => {
  const ready = { status: 'ready' } as ScopeResponse;
  const error: ScopeResponse = { status: 'error', message: "Couldn't reach the planner's server." };
  assert.equal(replacesStoredScope(ready, error), false);
  assert.equal(replacesStoredScope(undefined, error), true);
  assert.equal(replacesStoredScope(unreadable('2026-01-01T00:00:00Z'), error), true);
  assert.equal(replacesStoredScope(ready, ready), true);
  assert.equal(replacesStoredScope(error, ready), true);
});

test('scopePollStep keeps stored ready scope over a failed poll and polls on while polls remain', () => {
  const ready = { status: 'ready', refreshing: false } as ScopeResponse;
  const refreshing = { status: 'ready', refreshing: true } as ScopeResponse;
  const error: ScopeResponse = { status: 'error', message: "Couldn't reach the planner's server." };
  assert.deepEqual(scopePollStep(refreshing, error, 3, 15), { store: false, again: true });
  assert.deepEqual(scopePollStep(ready, error, 0, 15), { store: false, again: true });
  assert.deepEqual(scopePollStep(refreshing, error, 15, 15), { store: false, again: false });
  assert.deepEqual(scopePollStep(undefined, error, 0, 15), { store: true, again: false });
  assert.deepEqual(scopePollStep(refreshing, refreshing, 0, 15), { store: true, again: true });
  assert.deepEqual(scopePollStep(refreshing, ready, 0, 15), { store: true, again: false });
});

test('polledScope shows stored ready scope over a failed poll, settled once polling stops', () => {
  const ready = { status: 'ready', refreshing: false } as ScopeResponse;
  const refreshing = { status: 'ready', refreshing: true } as ScopeResponse;
  const error: ScopeResponse = { status: 'error', message: "Couldn't reach the planner's server." };
  assert.equal(polledScope(refreshing, error, false, true), refreshing);
  assert.deepEqual(polledScope(refreshing, error, false, false), ready);
  assert.equal(polledScope(undefined, error, true, false), error);
  assert.equal(polledScope(refreshing, refreshing, true, true), refreshing);
  assert.deepEqual(polledScope(ready, refreshing, true, false), ready);
  assert.equal(refreshing.status === 'ready' && refreshing.refreshing, true);
});
