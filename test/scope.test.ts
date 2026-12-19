import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_VIEW, analyzeScope, canForecast, isCreep, shortLabel, DEFAULT_POINTS, hasSubIssues, issueCompleted, issueKey, localMidnight, maxCreepForTarget, milestoneNames, netChanges, parseGitHubIssueUrl, pointsOf, projectFinish, releaseForecast, splitNote, targetStatus, trackingFromHistory, type HistoryIssue, type ScopeHistory, type ScopeAnalysis, type ScopeIssue, type ScopeTracking, type ScopeEvent, type ScopeSummary } from '../src/scope.ts';
import { closeReason, issueKey as serverIssueKey, normalizeEvent, parseIssueUrl, pointsFrom } from '../server/scope.js';

test('isCreep: only new open additions count as creep', () => {
  const issue = (state: 'open' | 'closed'): ScopeIssue => ({ id: 'I', number: 5, title: 'Task', url: '', parentId: 'R', state });
  const event = (over: Partial<ScopeEvent>): ScopeEvent => ({ at: '2026-10-19T00:00:00Z', kind: 'added', issue: issue('open'), origin: 'new', ...over });
  assert.equal(isCreep(event({})), true);
  assert.equal(isCreep(event({ issue: issue('closed') })), false);
  assert.equal(isCreep(event({ origin: 'split' })), false);
  assert.equal(isCreep(event({ origin: 'moved' })), false);
  assert.equal(isCreep(event({ origin: undefined })), false);
  assert.equal(isCreep(event({ kind: 'removed' })), false);
});

test('canForecast: only statuses with a finish estimate', () => {
  for (const s of ['converging', 'not-converging', 'just-started', 'not-started'] as const) assert.equal(canForecast(s), true, s);
  for (const s of ['empty', 'done', 'too-early', 'no-progress'] as const) assert.equal(canForecast(s), false, s);
});

test('shortLabel: milestone number from the title, else the issue number', () => {
  assert.equal(shortLabel({ number: 7, title: 'M4: Foo' }), 'M4');
  assert.equal(shortLabel({ number: 7, title: 'Epic Milestone 12: Bar' }), 'M12');
  assert.equal(shortLabel({ number: 7, title: 'Epic milestone 3: Baz' }), 'M3');
  assert.equal(shortLabel({ number: 7, title: 'Polish the exports' }), '#7');
  assert.equal(shortLabel({ number: 7, title: 'Upgrade M4A1 parser' }), '#7');
});

test('issueCompleted: only a tracked issue closed as completed is done', () => {
  const history = (root: Partial<HistoryIssue>) => ({
    fetchedAt: '2026-10-19T00:00:00Z',
    root: { id: 'R', number: 1 },
    contextId: 'P',
    unreadable: 0,
    issues: [
      { id: 'P', number: 9, title: 'Parent', url: '', createdAt: '', state: 'closed' as const, closeReason: 'completed' as const, children: ['R'], events: [] },
      { id: 'R', number: 1, title: 'Epic', url: '', createdAt: '', state: 'open' as const, children: [], events: [], ...root },
    ],
  });
  assert.equal(issueCompleted(history({ state: 'closed', closeReason: 'completed' })), true);
  assert.equal(issueCompleted(history({ state: 'closed', closeReason: 'not_planned' })), false);
  assert.equal(issueCompleted(history({})), false);
});

test('pointsOf defaults to 3 when unset or invalid', () => {
  assert.equal(DEFAULT_POINTS, 3);
  assert.equal(pointsOf({ points: null }), 3);
  assert.equal(pointsOf({}), 3);
  assert.equal(pointsOf({ points: 0 }), 3);
  assert.equal(pointsOf({ points: 8 }), 8);
});

test('pointsFrom takes the first numeric Points value', () => {
  assert.equal(pointsFrom({ nodes: [{ fieldValueByName: null }, { fieldValueByName: { name: '5' } }] }), 5);
  assert.equal(pointsFrom({ nodes: [{ fieldValueByName: { name: 'XL' } }] }), null);
  assert.equal(pointsFrom({ nodes: [{ fieldValueByName: { name: '5XL' } }, { fieldValueByName: { name: '2' } }] }), 2);
  assert.equal(pointsFrom({ nodes: [{ fieldValueByName: { number: 2 } }] }), 2);
  assert.equal(pointsFrom(undefined), null);
});

test('normalizeEvent maps GitHub timeline nodes to scope history events', () => {
  const at = '2026-01-05T10:00:00Z';
  assert.deepEqual(normalizeEvent({ __typename: 'SubIssueAddedEvent', createdAt: at, subIssue: { id: 'I_1' } }), { t: 'add', at, id: 'I_1' });
  assert.deepEqual(normalizeEvent({ __typename: 'SubIssueRemovedEvent', createdAt: at, subIssue: { id: 'I_2' } }), { t: 'remove', at, id: 'I_2' });
  assert.deepEqual(
    normalizeEvent({ __typename: 'ParentIssueRemovedEvent', createdAt: at, parent: { id: 'P_1', number: 7, title: 'Epic', extra: true } }),
    { t: 'unparent', at, parent: { id: 'P_1', number: 7, title: 'Epic' } },
  );
  assert.deepEqual(normalizeEvent({ __typename: 'ReopenedEvent', createdAt: at }), { t: 'reopen', at });
  for (const [stateReason, reason] of [['NOT_PLANNED', 'not_planned'], ['DUPLICATE', 'duplicate'], ['COMPLETED', 'completed'], [null, 'completed']]) {
    assert.deepEqual(normalizeEvent({ __typename: 'ClosedEvent', createdAt: at, stateReason }), { t: 'close', at, reason });
  }
});

test('normalizeEvent drops events it cannot use', () => {
  const at = '2026-01-05T10:00:00Z';
  assert.equal(normalizeEvent({ __typename: 'SubIssueAddedEvent', createdAt: at, subIssue: null }), null);
  assert.equal(normalizeEvent({ __typename: 'SubIssueRemovedEvent', createdAt: at, subIssue: null }), null);
  assert.equal(normalizeEvent({ __typename: 'ParentIssueRemovedEvent', createdAt: at, parent: null }), null);
  assert.equal(normalizeEvent({ __typename: 'LabeledEvent', createdAt: at }), null);
  assert.equal(normalizeEvent(null), null);
  assert.equal(normalizeEvent(undefined), null);
});

test('closeReason treats only not planned and duplicate as removals', () => {
  assert.equal(closeReason('NOT_PLANNED'), 'not_planned');
  assert.equal(closeReason('DUPLICATE'), 'duplicate');
  assert.equal(closeReason('COMPLETED'), 'completed');
  assert.equal(closeReason(undefined), 'completed');
});

test('parseIssueUrl accepts only GitHub issue URLs', () => {
  assert.deepEqual(parseIssueUrl('https://github.com/owner/repo/issues/123'), { owner: 'owner', repo: 'repo', number: 123 });
  for (const url of [
    'https://github.com/owner/repo/issues/123/',
    'https://github.com/owner/repo/issues/123?foo=bar',
    'https://github.com/owner/repo/issues/123#issuecomment-1',
    '  https://github.com/owner/repo/issues/123\n',
    'http://github.com/owner/repo/issues/123',
    'https://GitHub.COM/owner/repo/issues/123',
    'https://www.github.com/owner/repo/issues/123',
    'https://WWW.GitHub.com/owner/repo/issues/123',
  ]) assert.deepEqual(parseIssueUrl(url), { owner: 'owner', repo: 'repo', number: 123 }, url);
  for (const url of [
    'https://github.com/owner/repo/pull/1',
    'https://github.com/owner/repo/issues/1/foo',
    'https://example.com/owner/repo/issues/1',
    'https://github.com.evil.com/owner/repo/issues/1',
    'https://gist.github.com/owner/repo/issues/1',
    'https://notgithub.com/owner/repo/issues/1',
    'https://wwwgithub.com/owner/repo/issues/1',
    'https://github.com/owner/repo/issues/abc',
    undefined,
    null,
    123,
  ]) assert.equal(parseIssueUrl(url), null, String(url));
});

test('server issueKey lowercases owner/repo#number', () => {
  assert.equal(serverIssueKey({ owner: 'Owner', repo: 'My.Repo', number: 7 }), 'owner/my.repo#7');
  assert.equal(serverIssueKey(parseIssueUrl('https://github.com/Acme/Widgets/issues/42')!), 'acme/widgets#42');
});

const asOf = new Date(2026, 9, 19, 12).toISOString(); // a Monday
const summary = (over: Partial<ScopeSummary>, rates: [number, number][] = [[1, 0]]): ScopeSummary => ({
  asOf,
  status: 'converging',
  remaining: 2.3,
  pace: {
    own: null, ownWeight: 1, references: [],
    scenarios: rates.map(([completionRate, creepRate]) => ({ label: 'x', completionRate, creepRate })),
    completionRate: rates[0][0],
    creepRate: rates[0][1],
  },
  ...over,
} as ScopeSummary);

test('targetStatus: a converging forecast that finishes after the target is late', () => {
  // 2.3 weeks at 1 pt/week finishes Wednesday Nov 4.
  assert.equal(targetStatus(summary({}), '2026-11-06'), 'on-track');
  assert.equal(targetStatus(summary({}), '2026-11-02'), 'at-risk');
  assert.equal(targetStatus(summary({}), '2026-10-30'), 'late');
  assert.equal(targetStatus(summary({}, [[1, 1]]), '2027-06-01'), 'late');
});

test('targetStatus: ranges are at risk when only some estimates miss', () => {
  assert.equal(targetStatus(summary({ status: 'just-started' }, [[2, 0], [0.5, 0]]), '2026-11-06'), 'at-risk');
  assert.equal(targetStatus(summary({ status: 'just-started' }, [[2, 0], [1.5, 0]]), '2026-11-06'), 'on-track');
  // Both estimates finish Wed 2026-11-04, in the target's week: at risk, like a single estimate.
  assert.equal(targetStatus(summary({}, [[1, 0], [0.99, 0]]), '2026-11-02'), 'at-risk');
  assert.equal(targetStatus(summary({}, [[1, 0], [0.99, 0]]), '2026-10-30'), 'late');
});

test('targetStatus: a passed target is late; nothing to compare is null', () => {
  assert.equal(targetStatus(summary({ status: 'too-early', pace: null }), '2026-10-16'), 'late');
  assert.equal(targetStatus(summary({ status: 'too-early', pace: null }), '2026-11-06'), null);
  assert.equal(targetStatus(summary({ status: 'done', remaining: 0 }), '2026-10-16'), null);
  assert.equal(targetStatus(summary({}), undefined), null);
});

test('targetStatus: targets and forecasts in years 0001–0099 stay in those years', () => {
  // 2.3 weeks at 1 pt/week from Jan 5, 99 finishes Jan 21, 99.
  const early = summary({ asOf: new Date(localMidnight(99, 0, 5).getTime() + 12 * 3600_000).toISOString() });
  assert.equal(targetStatus(early, '0099-01-25'), 'on-track');
  assert.equal(targetStatus(early, '0099-01-10'), 'late');
  // A year-99 target long passed by 1998 is late, not read as 1999.
  assert.equal(targetStatus(summary({ status: 'too-early', pace: null, asOf: new Date(1998, 5, 1).toISOString() }), '0099-01-05'), 'late');
});

const inZone = (zone: string, run: () => void) => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = zone;
    run();
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
};

test('targetStatus and maxCreepForTarget: the target ends at local midnight on DST-change days', () => {
  inZone('America/New_York', () => {
    // Nov 1, 2026 is a 25-hour day: 23:30 is still the target day.
    const fallBack = summary({ asOf: new Date(2026, 10, 1, 23, 30).toISOString(), remaining: 0.001 });
    assert.equal(targetStatus(fallBack, '2026-11-01'), 'on-track');
    assert.notEqual(maxCreepForTarget(fallBack, '2026-11-01'), null);
    // Mar 8, 2026 is a 23-hour day: at 00:30 on Mar 9 it has passed.
    const springForward = summary({ asOf: new Date(2026, 2, 9, 0, 30).toISOString(), remaining: 0.001 });
    assert.equal(maxCreepForTarget(springForward, '2026-03-08'), null);
    assert.equal(targetStatus(springForward, '2026-03-08'), 'late');
  });
});

test('targetStatus: a finish later in the target week is at risk where DST skips midnight', () => {
  inZone('America/Santiago', () => {
    // Sep 6, 2026 starts at 01:00; the finish is that Sunday, two days after a Friday target.
    const s = summary({ asOf: new Date(2026, 7, 31, 12).toISOString(), remaining: 6 / 7 });
    assert.equal(projectFinish(s, 1)!.central!.date, '2026-09-06');
    assert.equal(targetStatus(s, '2026-09-04'), 'at-risk');
  });
  inZone('Africa/Cairo', () => {
    // Apr 24, 2026 starts at 01:00; the finish is that Friday, two days after a Wednesday target.
    const s = summary({ asOf: new Date(2026, 3, 20, 12).toISOString(), remaining: 4 / 7 });
    assert.equal(projectFinish(s, 1)!.central!.date, '2026-04-24');
    assert.equal(targetStatus(s, '2026-04-22'), 'at-risk');
  });
});

test('projectFinish: null without a pace, a forecastable status, or remaining work', () => {
  assert.equal(projectFinish(summary({ pace: null }), 1), null);
  assert.equal(projectFinish(summary({ status: 'too-early' }), 1), null);
  assert.equal(projectFinish(summary({ status: 'no-progress' }), 1), null);
  assert.equal(projectFinish(summary({ remaining: 0 }), 1), null);
});

test('projectFinish: the multiplier scales how much creep slows the finish', () => {
  const s = summary({}, [[1, 0.5]]);
  const none = projectFinish(s, 0)!;
  const full = projectFinish(s, 1)!;
  assert.ok(Math.abs(none.central!.weeks - 2.3) < 1e-9);
  assert.equal(none.central!.date, '2026-11-04');
  assert.ok(Math.abs(full.central!.weeks - 4.6) < 1e-9);
  assert.ok(full.central!.date! > none.central!.date!);
  assert.equal(full.isRange, false);
  assert.equal(projectFinish(summary({}, [[1, 1]]), 1)!.central, null);
});

test('projectFinish: several scenarios give a range from fastest to slowest', () => {
  const f = projectFinish(summary({ status: 'just-started' }, [[1, 0], [2, 0], [0.5, 0]]), 1)!;
  assert.equal(f.isRange, true);
  assert.ok(Math.abs(f.fastest!.weeks - 1.15) < 1e-9);
  assert.ok(Math.abs(f.slowest!.weeks - 4.6) < 1e-9);
  assert.ok(Math.abs(f.central!.weeks - 2.3) < 1e-9);

  const stuck = projectFinish(summary({ status: 'just-started' }, [[2, 0], [1, 1]]), 1)!;
  assert.ok(Math.abs(stuck.fastest!.weeks - 1.15) < 1e-9);
  assert.equal(stuck.slowest, null);
  assert.equal(projectFinish(summary({ status: 'just-started' }, [[2, 0], [1, 1]]), 0)!.slowest!.weeks, 2.3);
});

test('maxCreepForTarget: null without a started forecast or once the target has ended', () => {
  assert.equal(maxCreepForTarget(summary({ pace: null }), '2026-11-06'), null);
  assert.equal(maxCreepForTarget(summary({ status: 'not-started' }), '2026-11-06'), null);
  assert.equal(maxCreepForTarget(summary({ status: 'too-early' }), '2026-11-06'), null);
  assert.equal(maxCreepForTarget(summary({}), '2026-10-18'), null);
});

test('maxCreepForTarget: completion rate minus what the rest needs, counting the whole target day', () => {
  // asOf is noon Oct 19, so the end of Nov 1 is 13.5 days away. Tolerances absorb a DST hour.
  const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 0.01, `${a} ≈ ${b}`);
  near(maxCreepForTarget(summary({}, [[2, 0]]), '2026-11-01'), 2 - 2.3 / (13.5 / 7));
  // Misses even with no new scope.
  near(maxCreepForTarget(summary({}), '2026-10-25'), 1 - 2.3 / (6.5 / 7));
  // The target day itself still counts: half a day is left.
  near(maxCreepForTarget(summary({}), '2026-10-19'), 1 - 2.3 / (0.5 / 7));
});

const url = (n: number) => `https://github.com/acme/app/issues/${n}`;
const epic = (views: [number, ScopeSummary][]): ScopeAnalysis => ({
  views: views.map(([n, s]) => ({ id: `m${n}`, label: `M${n}`, issue: { url: url(n) } as ScopeAnalysis['views'][number]['issue'], summary: s })),
  hasBreakdown: true, defaultViewId: 'm1', reference: [], outside: null,
});

test('releaseForecast: a milestone card uses its epic milestone and shows the forecast finish when late', () => {
  const a = epic([[11, summary({ status: 'just-started' }, [[2, 0], [0.5, 0]])], [12, summary({})]]);
  assert.deepEqual(releaseForecast(a, url(12), '2026-10-30'), { status: 'late', finishWeek: '2026-11-02' });
  assert.deepEqual(releaseForecast(a, url(12), '2026-11-06'), { status: 'on-track', finishWeek: '2026-11-02' });
  // A range of estimates shows its first and last finish weeks, as the milestone table does.
  assert.deepEqual(releaseForecast(a, url(11), '2026-11-06'), { status: 'at-risk', finishWeek: '2026-10-26', finishWeekEnd: '2026-11-16' });
  assert.equal(releaseForecast(a, url(99), '2026-10-30'), null);
  // An epic has no combined forecast, so its own release card shows nothing.
  assert.equal(releaseForecast(a, undefined, '2026-10-30'), null);
});

test('releaseForecast: a project card uses the whole issue when it has no milestones', () => {
  const single: ScopeAnalysis = { ...epic([]), hasBreakdown: false, views: [{ id: 'all', label: 'All', issue: null, summary: summary({}, [[1, 1]]) }] };
  assert.deepEqual(releaseForecast(single, undefined, '2027-06-01'), { status: 'late', finishWeek: null });
  assert.equal(releaseForecast(single, url(12), '2027-06-01'), null);
});

const issue = (n: number) => ({ id: `i${n}`, number: n, title: `#${n}` }) as ScopeEvent['issue'];
const ev = (day: number, kind: ScopeEvent['kind'], n: number): ScopeEvent => ({ at: `2026-10-${String(day).padStart(2, '0')}T12:00:00Z`, kind, issue: issue(n) });

test('netChanges collapses repeats per issue to the net change', () => {
  const newestFirst = (...e: ScopeEvent[]) => e.reverse();
  const events = newestFirst(
    ev(1, 'completed', 1), ev(2, 'added', 2), ev(5, 'reopened', 1), ev(6, 'completed', 2),
    ev(7, 'completed', 1), ev(8, 'added', 3), ev(9, 'removed', 3),
  );
  assert.deepEqual(netChanges(events).map(e => `${e.at.slice(8, 10)} ${e.kind} ${e.issue.number}`), [
    '07 completed 1',
    '06 completed 2',
    '02 added 2',
  ]);
});

test('parseGitHubIssueUrl accepts issue URLs and canonicalizes them', () => {
  const url = 'https://github.com/Acme/Repo/issues/12';
  const ref = { owner: 'Acme', repo: 'Repo', number: 12, url };
  assert.deepEqual(parseGitHubIssueUrl(url), ref);
  assert.deepEqual(parseGitHubIssueUrl(`  ${url}/#issuecomment-1 `), ref);
  assert.deepEqual(parseGitHubIssueUrl(`${url}?x=1`), ref);
});

test('parseGitHubIssueUrl accepts a www.github.com issue URL as the same issue', () => {
  const ref = { owner: 'Acme', repo: 'Repo', number: 12, url: 'https://github.com/Acme/Repo/issues/12' };
  assert.deepEqual(parseGitHubIssueUrl('https://www.github.com/Acme/Repo/issues/12'), ref);
  assert.deepEqual(parseGitHubIssueUrl('https://WWW.GitHub.com/Acme/Repo/issues/12/'), ref);
  for (const url of ['https://gist.github.com/Acme/Repo/issues/12', 'https://notgithub.com/Acme/Repo/issues/12']) {
    assert.equal(parseGitHubIssueUrl(url), null, url);
  }
});

test('parseGitHubIssueUrl rejects pull requests, scheme-less links and empty input', () => {
  for (const url of ['https://github.com/a/b/pull/7', 'github.com/a/b/issues/7', '', undefined]) {
    assert.equal(parseGitHubIssueUrl(url), null, String(url));
  }
});

test('parseGitHubIssueUrl returns null for a non-string value', () => {
  for (const url of [123, {}, ['https://github.com/a/b/issues/7']]) {
    assert.equal(parseGitHubIssueUrl(url as any), null);
  }
});

test('issueKey matches the same issue regardless of case', () => {
  assert.equal(issueKey({ owner: 'Acme', repo: 'Repo', number: 12 }), 'acme/repo#12');
  assert.equal(issueKey(parseGitHubIssueUrl('https://GitHub.com/ACME/repo/issues/12#x')!), issueKey(parseGitHubIssueUrl('https://github.com/acme/Repo/issues/12')!));
});

test('milestoneNames: tagged titles keep only the unshared part of the tag', () => {
  assert.deepEqual(
    milestoneNames(['[3232 M1] Code Security risk assessment', '[3232 M2] Rollout']),
    ['M1: Code Security risk assessment', 'M2: Rollout'],
  );
  assert.deepEqual(milestoneNames(['[3232 M1]', '[3232 M2] Rollout']), ['M1', 'M2: Rollout']);
  assert.deepEqual(milestoneNames(['[Team A] One', '[Team A] Two']), ['One', 'Two']);
});

test('milestoneNames: untagged titles drop shared leading words and shorten "Milestone N"', () => {
  assert.deepEqual(
    milestoneNames(['Invoice exports Milestone 1 Setup', 'Invoice exports Milestone 2 Launch']),
    ['M1 Setup', 'M2 Launch'],
  );
});

test('milestoneNames: a single title only shortens "Milestone N"', () => {
  assert.deepEqual(milestoneNames(['Only one Milestone 3']), ['Only one M3']);
});

test('milestoneNames: shared words never split a parenthesized group', () => {
  assert.deepEqual(milestoneNames(['Exports (beta) one', 'Exports (beta) two']), ['one', 'two']);
  assert.deepEqual(milestoneNames(['Exports (beta one) A', 'Exports (beta two) B']), ['(beta one) A', '(beta two) B']);
  assert.deepEqual(milestoneNames(['Exports [beta one] A', 'Exports [beta two] B']), ['[beta one] A', '[beta two] B']);
});

const histIssue = (id: string, number: number, extra: Partial<HistoryIssue> = {}): HistoryIssue => ({
  id, number, title: `Issue ${number}`, url: '', createdAt: '2026-01-01T00:00:00.000Z', state: 'open', children: [], events: [], ...extra,
});
const histOf = (issues: HistoryIssue[]): ScopeHistory => ({
  fetchedAt: '2026-01-20T00:00:00.000Z', root: { id: 'R', number: 1 }, contextId: 'R', unreadable: 0, issues,
});
const issueIn = (t: ReturnType<typeof trackingFromHistory>, i: number, id: string) =>
  t.snapshots[i].issues.find(x => x.id === id);

test('trackingFromHistory: a close reason fixed within 10 minutes replaces the original close', () => {
  const run = (fixAt: string) => trackingFromHistory(histOf([
    histIssue('R', 1, { children: ['C'], events: [{ t: 'add', at: '2026-01-02T00:00:00.000Z', id: 'C' }] }),
    histIssue('C', 2, {
      state: 'closed', closeReason: 'completed', closedAt: fixAt,
      events: [
        { t: 'close', at: '2026-01-03T00:00:00.000Z', reason: 'not_planned' },
        { t: 'close', at: fixAt, reason: 'completed' },
      ],
    }),
  ]), '2026-01-20T00:00:00.000Z');

  const fixed = run('2026-01-03T00:05:00.000Z');
  assert.deepEqual(fixed.snapshots.map(s => s.observedAt), ['2026-01-02T00:00:00.000Z', '2026-01-03T00:00:00.000Z']);
  assert.equal(issueIn(fixed, 1, 'C')?.closeReason, 'completed');

  const later = run('2026-01-03T00:20:00.000Z');
  assert.deepEqual(later.snapshots.map(s => s.observedAt), ['2026-01-02T00:00:00.000Z', '2026-01-03T00:00:00.000Z', '2026-01-03T00:20:00.000Z']);
  assert.equal(issueIn(later, 1, 'C')?.closeReason, 'not_planned');
  assert.equal(issueIn(later, 2, 'C')?.closeReason, 'completed');
});

test("trackingFromHistory: GitHub's current state wins over incomplete history", () => {
  const run = (c: Partial<HistoryIssue>) => trackingFromHistory(histOf([
    histIssue('R', 1, { children: ['C'], events: [{ t: 'add', at: '2026-01-02T00:00:00.000Z', id: 'C' }] }),
    histIssue('C', 2, c),
  ]), '2026-01-20T00:00:00.000Z');

  const closed = run({ state: 'closed', closeReason: 'completed', closedAt: '2026-01-05T00:00:00.000Z' });
  assert.deepEqual(closed.snapshots.map(s => s.observedAt), ['2026-01-02T00:00:00.000Z', '2026-01-05T00:00:00.000Z']);
  assert.equal(issueIn(closed, 0, 'C')?.state, 'open');
  assert.equal(issueIn(closed, 1, 'C')?.state, 'closed');
  assert.equal(issueIn(closed, 1, 'C')?.closeReason, 'completed');

  const noDate = run({ state: 'closed', closeReason: 'not_planned' });
  assert.equal(noDate.snapshots.at(-1)?.observedAt, '2026-01-20T00:00:00.000Z');
  assert.equal(issueIn(noDate, 1, 'C')?.closeReason, 'not_planned');

  // History says closed, GitHub says open again: reopened at fetch time.
  const reopened = run({ state: 'open', events: [{ t: 'close', at: '2026-01-04T00:00:00.000Z', reason: 'completed' }] });
  assert.deepEqual(reopened.snapshots.map(s => issueIn(reopened, reopened.snapshots.indexOf(s), 'C')?.state), ['open', 'closed', 'open']);
  assert.equal(reopened.snapshots.at(-1)?.observedAt, '2026-01-20T00:00:00.000Z');
});

test('trackingFromHistory: a sub-issue with no "added" record counts from creation, with a warning', () => {
  const t = trackingFromHistory(histOf([
    histIssue('R', 1, { createdAt: '2026-01-02T00:00:00.000Z', children: ['A', 'B'] }),
    histIssue('A', 2, { createdAt: '2026-01-01T00:00:00.000Z' }),
    histIssue('B', 3, { createdAt: '2026-01-04T00:00:00.000Z' }),
  ]), '2026-01-20T00:00:00.000Z');
  // A predates its parent, so it counts from the parent's creation.
  assert.deepEqual(t.snapshots.map(s => [s.observedAt, s.issues.map(i => i.id)]), [
    ['2026-01-02T00:00:00.000Z', ['A']],
    ['2026-01-04T00:00:00.000Z', ['A', 'B']],
  ]);
  assert.deepEqual(t.warnings, ['GitHub has no record of when 2 issues were added, so they count from creation.']);

  const one = trackingFromHistory(histOf([
    histIssue('R', 1, { children: ['A', 'B'], events: [{ t: 'add', at: '2026-01-03T00:00:00.000Z', id: 'B' }] }),
    histIssue('A', 2),
    histIssue('B', 3),
  ]), '2026-01-20T00:00:00.000Z');
  assert.deepEqual(one.warnings, ['GitHub has no record of when 1 issue was added, so it counts from creation.']);

  const dated = trackingFromHistory(histOf([
    histIssue('R', 1, { children: ['A'], events: [{ t: 'add', at: '2026-01-03T00:00:00.000Z', id: 'A' }] }),
    histIssue('A', 2),
  ]), '2026-01-20T00:00:00.000Z');
  assert.equal(dated.warnings, undefined);
});

test('trackingFromHistory: where parent memberships overlap, the later one wins', () => {
  const t = trackingFromHistory(histOf([
    histIssue('R', 1, { children: ['M1', 'M2'] }),
    // M1 has no removal record for C; C is now under M2.
    histIssue('M1', 2, { events: [{ t: 'add', at: '2026-01-03T00:00:00.000Z', id: 'C' }] }),
    histIssue('M2', 3, { children: ['C'], events: [{ t: 'add', at: '2026-01-06T00:00:00.000Z', id: 'C' }] }),
    histIssue('C', 4),
  ]), '2026-01-20T00:00:00.000Z');
  const parentOfC = t.snapshots.map(s => [s.observedAt, s.issues.filter(i => i.id === 'C').map(i => i.parentId)]);
  assert.deepEqual(parentOfC, [
    ['2026-01-01T00:00:00.000Z', []],
    ['2026-01-03T00:00:00.000Z', ['M1']],
    ['2026-01-06T00:00:00.000Z', ['M2']],
  ]);
});

test('hasSubIssues: true when the issue has, or ever had, sub-issues', () => {
  const at = '2026-01-20T00:00:00.000Z';
  assert.equal(hasSubIssues(trackingFromHistory(histOf([histIssue('R', 1)]), at)), false);

  const current = trackingFromHistory(histOf([
    histIssue('R', 1, { children: ['A'], events: [{ t: 'add', at: '2026-01-03T00:00:00.000Z', id: 'A' }] }),
    histIssue('A', 2),
  ]), at);
  assert.equal(hasSubIssues(current), true);

  const removed = trackingFromHistory(histOf([
    histIssue('R', 1, { events: [
      { t: 'add', at: '2026-01-03T00:00:00.000Z', id: 'A' },
      { t: 'remove', at: '2026-01-05T00:00:00.000Z', id: 'A' },
    ] }),
    histIssue('A', 2),
  ]), at);
  assert.equal(removed.snapshots.at(-1)?.issues.some(i => i.id === 'A'), false);
  assert.equal(hasSubIssues(removed), true);
});

const ROOT = 'ROOT';
const sub = (id: string, parentId: string, over: Partial<ScopeIssue> = {}): ScopeIssue => ({
  id, number: Number(id.replace(/\D/g, '')) || 1, title: id, url: '', parentId, state: 'open', ...over,
});
const done = { state: 'closed', closeReason: 'completed' } as const;
const tracking = (snapshots: [string, ScopeIssue[]][]): ScopeTracking => ({
  source: 'demo',
  root: { id: ROOT, number: 100 },
  snapshots: snapshots.map(([observedAt, issues]) => ({ observedAt, issues })),
  checkedAt: snapshots[snapshots.length - 1][0],
});

test('analyzeScope: without Batch sub-issues, one view of the whole tree', () => {
  const a = analyzeScope(tracking([['2026-10-01T00:00:00Z', [
    sub('A1', ROOT, { issueType: 'Task' }),
    sub('A2', ROOT),
    sub('A3', 'A2', { issueType: 'Batch' }),
  ]]]));
  assert.deepEqual(a.views.map(v => v.id), [ALL_VIEW]);
  assert.equal(a.hasBreakdown, false);
  assert.equal(a.defaultViewId, ALL_VIEW);
  assert.equal(a.outside, null);
});

test('analyzeScope: one view per direct Batch sub-issue, in GitHub order', () => {
  const a = analyzeScope(tracking([['2026-10-01T00:00:00Z', [
    sub('B2', ROOT, { issueType: 'Batch' }),
    sub('X1', 'B2'),
    sub('N1', 'X1', { issueType: 'Batch' }),
    sub('N2', 'N1'),
    sub('B1', ROOT, { issueType: 'Batch' }),
    sub('X2', 'B1'),
    sub('E1', ROOT, { issueType: 'Batch' }),
    sub('T1', ROOT, { issueType: 'Task' }),
    sub('T2', ROOT, done),
  ]]]));
  assert.equal(a.hasBreakdown, true);
  assert.deepEqual(a.views.map(v => v.id), ['B2', 'B1', 'E1']);
  assert.equal(a.views.find(v => v.id === 'E1')!.summary.status, 'empty');
  // The nested Batch is not a milestone; its leaf counts toward the milestone containing it.
  assert.deepEqual(a.views[0].summary.remainingIssues.map(r => r.issue.id), ['N2']);
  assert.deepEqual(a.outside, { total: 2, open: 1 });
});

test('analyzeScope: default view is the first milestone in progress, not a done one', () => {
  const day = (d: number) => `2026-10-${String(d).padStart(2, '0')}T00:00:00Z`;
  const snap = (d2: Partial<ScopeIssue>) => [
    sub('B1', ROOT, { issueType: 'Batch' }),
    sub('D1', 'B1', done),
    sub('B2', ROOT, { issueType: 'Batch' }),
    sub('L1', 'B2', d2),
    sub('L2', 'B2'),
  ];
  const a = analyzeScope(tracking([
    [day(1), snap({})],
    [day(15), snap(done)],
  ]));
  assert.equal(a.views.find(v => v.id === 'B1')!.summary.status, 'done');
  assert.ok(['converging', 'not-converging', 'just-started'].includes(a.views.find(v => v.id === 'B2')!.summary.status));
  assert.equal(a.defaultViewId, 'B2');
});

test('splitNote: singular for one part, no count for none', () => {
  assert.equal(splitNote(0), 'No sub-issues in scope');
  assert.equal(splitNote(1), 'Into 1 sub-issue');
  assert.equal(splitNote(3), 'Into 3 sub-issues');
});

test('analyzeScope: split notes name one sub-issue, or none in scope', () => {
  const day = (d: number) => `2026-10-${String(d).padStart(2, '0')}T00:00:00Z`;
  const a = analyzeScope(tracking([
    [day(1), [sub('A1', ROOT), sub('A2', ROOT), sub('A5', ROOT)]],
    [day(8), [sub('A1', ROOT), sub('A2', ROOT), sub('A5', ROOT, done)]],
    [day(15), [
      sub('A1', ROOT), sub('A2', ROOT), sub('A5', ROOT, done),
      sub('A3', 'A1'), sub('A4', 'A2', { state: 'closed', closeReason: 'not_planned' }),
    ]],
  ]));
  const splits = a.views.at(-1)!.summary.events.filter(e => e.kind === 'split').map(e => [e.issue.id, e.note]);
  assert.deepEqual(splits.sort(), [['A1', 'Into 1 sub-issue'], ['A2', 'No sub-issues in scope']]);
});
