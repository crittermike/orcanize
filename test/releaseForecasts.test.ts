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

// scopeApi fetches /api/config when it loads.
globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch;
const { analysisOfResponse, settledLoader } = await import('../src/releaseForecasts.ts');
type ScopeResponse = NonNullable<Parameters<typeof analysisOfResponse>[0]>;

const ready = (): ScopeResponse => ({
  status: 'ready',
  checkedAt: '2026-03-02T00:00:00Z',
  refreshError: null,
  refreshing: false,
  history: {
    fetchedAt: '2026-03-02T00:00:00Z',
    root: { id: 'R', number: 1 },
    contextId: 'R',
    unreadable: 0,
    issues: [
      { id: 'R', number: 1, title: 'Epic', url: 'https://github.com/o/r/issues/1', createdAt: '2026-01-01T00:00:00Z', state: 'open', children: ['A'], events: [{ t: 'add', at: '2026-01-02T00:00:00Z', id: 'A' }] },
      { id: 'A', number: 2, title: 'Task', url: 'https://github.com/o/r/issues/2', createdAt: '2026-01-02T00:00:00Z', state: 'open', children: [], events: [] },
    ],
  },
});

test('analysisOfResponse builds the analysis once per stored response', () => {
  const res = ready();
  const first = analysisOfResponse(res);
  assert.ok(first);
  assert.equal(analysisOfResponse(res), first);
  const next = analysisOfResponse(ready());
  assert.ok(next);
  assert.notEqual(next, first);
});

test('analysisOfResponse is null without ready scope', () => {
  assert.equal(analysisOfResponse(undefined), null);
  assert.equal(analysisOfResponse({ status: 'unreadable', at: '2026-01-01T00:00:00Z' }), null);
  assert.equal(analysisOfResponse({ status: 'error', message: 'x' }), null);
});

test('settledLoader loads only the key still wanted once typing settles', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const loaded: string[] = [];
  const loader = settledLoader(key => loaded.push(key), 700);
  for (const n of ['1', '12', '123', '1234']) {
    loader.want([`issues/${n}`]);
    t.mock.timers.tick(300);
  }
  assert.deepEqual(loaded, []);
  t.mock.timers.tick(400);
  assert.deepEqual(loaded, ['issues/1234']);
});

test('settledLoader keeps a key\'s wait when other keys change, and cancel stops pending loads', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const loaded: string[] = [];
  const loader = settledLoader(key => loaded.push(key), 700);
  loader.want(['a']);
  t.mock.timers.tick(500);
  loader.want(['a', 'b']);
  t.mock.timers.tick(200);
  assert.deepEqual(loaded, ['a']);
  loader.want(['b']);
  loader.cancel();
  t.mock.timers.tick(1000);
  assert.deepEqual(loaded, ['a']);
});
