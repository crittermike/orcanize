import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { createScopeService, issueKey } from '../server/scope.js';

const ref = { owner: 'acme', repo: 'app', number: 7 };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Answers the head, issue-tree and points queries for one issue with no sub-issues. */
function githubOk(title: string) {
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const { query } = JSON.parse(String(init.body));
    if (query.includes('repository(')) {
      return json({ data: { repository: { issue: { id: 'I7', number: 7, parent: null, subIssues: { nodes: [] } } } } });
    }
    if (query.includes('projectItems')) {
      return json({ data: { nodes: [{ id: 'I7', projectItems: { nodes: [{ fieldValueByName: { number: 5 } }] } }] } });
    }
    return json({ data: { nodes: [{
      id: 'I7', number: 7, title, url: 'https://github.com/acme/app/issues/7', createdAt: '2026-10-01T00:00:00Z',
      state: 'OPEN', stateReason: null, closedAt: null, issueType: { name: 'Task' },
      subIssues: { totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
      timelineItems: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
    }] } });
  }) as typeof fetch;
}

const github502 = () => { globalThis.fetch = (async () => json({ message: 'bad gateway' }, 502)) as typeof fetch; };
const githubDown = () => { globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch; };

function setup() {
  const db = new Database(':memory:');
  const service = createScopeService({ db, token: 'x', repos: [] });
  /** Moves the cached row's timestamps back so the next refresh isn't skipped as too recent. */
  const age = (ms: number) => db.prepare('UPDATE scope_cache SET attempted_at = attempted_at - ?, fetched_at = fetched_at - ? WHERE issue_key = ?')
    .run(ms, ms, issueKey(ref));
  return { service, age };
}

test('scope service: a successful first fetch is ready with no refresh error', async () => {
  const { service } = setup();
  githubOk('Original');
  const res = await service.get(ref);
  assert.equal(res.status, 'ready');
  assert.equal(res.refreshError, null);
  assert.equal(res.history.issues[0].title, 'Original');
  assert.equal(res.history.issues[0].points, 5);
});

for (const [name, fail] of [['HTTP 502', github502], ['a network error', githubDown]] as const) {
  test(`scope service: a refresh failing with ${name} keeps the cached history`, async () => {
    const { service, age } = setup();
    githubOk('Original');
    await service.get(ref);
    age(60_000);

    fail();
    const res = await service.refresh(ref);
    assert.equal(res.status, 'ready');
    assert.equal(res.history.issues[0].title, 'Original');
    assert.ok(res.refreshError?.message);

    const again = await service.get(ref);
    assert.equal(again.status, 'ready');
    assert.equal(again.history.issues[0].title, 'Original');
  });
}

test('scope service: a later good refresh replaces the history and clears the error', async () => {
  const { service, age } = setup();
  githubOk('Original');
  await service.get(ref);
  age(60_000);
  github502();
  await service.refresh(ref);
  age(60_000);

  githubOk('Updated');
  const res = await service.refresh(ref);
  assert.equal(res.history.issues[0].title, 'Updated');
  assert.equal(res.refreshError, null);
});

test('scope service: a failed fetch with nothing cached is an error', async () => {
  const { service } = setup();
  github502();
  const res = await service.get(ref);
  assert.equal(res.status, 'error');
  assert.equal(res.message, 'GitHub returned HTTP 502');
});

test('scope service: the repo allowlist is case-insensitive', () => {
  const db = new Database(':memory:');
  const service = createScopeService({ db, token: 'x', repos: [' Acme/App ', ''] });
  assert.equal(service.allows({ owner: 'ACME', repo: 'app', number: 1 }), true);
  assert.equal(service.allows({ owner: 'acme', repo: 'other', number: 1 }), false);
  assert.equal(createScopeService({ db, token: 'x', repos: [] }).allows({ owner: 'any', repo: 'thing', number: 1 }), true);
});
