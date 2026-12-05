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

type Call = { url: string; init?: RequestInit };
let calls: Call[] = [];
let respond: (call: Call) => Promise<Response> = async () => new Response('{}', { status: 404 });
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const call = { url: String(url), init };
  calls.push(call);
  return respond(call);
}) as typeof fetch;

const stored = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (key: string) => stored.get(key) ?? null },
});

// The module fetches /api/config when it loads, so stub fetch before importing it.
const { requestScope } = await import('../src/scopeApi.ts');

function reset(handler: typeof respond) {
  calls = [];
  stored.clear();
  respond = handler;
}

const ok = async () => new Response(JSON.stringify({ status: 'unreadable', at: 'now' }), { status: 200 });
const SLUG = 'team plan/2';
const ISSUE = 'https://github.com/o/r/issues/7?x=1&y=2';

test('GETs the encoded scope path by default', async () => {
  reset(ok);
  await requestScope(SLUG, ISSUE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `/api/plans/team%20plan%2F2/scope?url=${encodeURIComponent(ISSUE)}`);
  assert.equal(calls[0].init?.method, 'GET');
});

test('POSTs the encoded refresh path when refresh is true', async () => {
  reset(ok);
  await requestScope(SLUG, ISSUE, true);
  assert.equal(calls[0].url, `/api/plans/team%20plan%2F2/scope/refresh?url=${encodeURIComponent(ISSUE)}`);
  assert.equal(calls[0].init?.method, 'POST');
});

test('sends the saved unlock token as a bearer header', async () => {
  reset(ok);
  stored.set(`plan-token:${SLUG}`, 'tok-123');
  await requestScope(SLUG, ISSUE);
  assert.deepEqual(calls[0].init?.headers, { Authorization: 'Bearer tok-123' });
});

test('sends no auth header without a saved token', async () => {
  reset(ok);
  stored.set('plan-token:other-plan', 'tok-other');
  await requestScope(SLUG, ISSUE);
  assert.deepEqual(calls[0].init?.headers, {});
});

test('a network failure becomes an error without a code', async () => {
  reset(async () => { throw new TypeError('Failed to fetch'); });
  assert.deepEqual(await requestScope(SLUG, ISSUE), {
    status: 'error',
    message: "Couldn't reach the planner's server.",
  });
});

for (const [code, message] of [
  [401, 'Unlock this plan to see scope.'],
  [403, "This plan doesn't link to that issue, or the planner isn't allowed to read its repo."],
  [503, "The planner isn't connected to GitHub."],
  [500, "The planner's server returned HTTP 500."],
] as const) {
  test(`HTTP ${code} maps to its error message`, async () => {
    reset(async () => new Response('{"ignored":true}', { status: code }));
    assert.deepEqual(await requestScope(SLUG, ISSUE), { status: 'error', code, message });
  });
}

test('an OK response returns the parsed body', async () => {
  const body = {
    status: 'ready',
    history: { root: 1 },
    checkedAt: '2026-12-01T00:00:00Z',
    refreshError: null,
    refreshing: false,
  };
  reset(async () => new Response(JSON.stringify(body), { status: 200 }));
  assert.deepEqual(await requestScope(SLUG, ISSUE), body);
});
