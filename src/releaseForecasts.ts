import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeScope, issueCompleted, releaseForecast, trackingFromHistory, type GitHubIssueRef, type ReleaseForecast, type ScopeAnalysis } from './scope';
import { URL_SETTLE_MS, lastScope, onScopeStored, replacesStoredScope, requestScope, scopeSourceFor, storeScope, useScopeConfig, type ScopeResponse, type ScopeSource } from './scopeApi';
import { chosenScenarios, demoScope } from './scopeDemo';
import type { Project } from './types';

/** Projects with a release card that a forecast could apply to. */
const hasRelease = (p: Project) =>
  !p.descoped && (!!p.releaseDate || !!p.milestones?.some(m => m.releaseDate && m.url));

/** Issues already requested on this page. */
const requested = new Set<string>();

const analyses = new WeakMap<ScopeResponse, ScopeAnalysis>();

/** The analysis of a stored scope response, built once per response object (project edits don't change it). */
export function analysisOfResponse(res: ScopeResponse | undefined): ScopeAnalysis | null {
  if (res?.status !== 'ready') return null;
  let analysis = analyses.get(res);
  if (!analysis) {
    analysis = analyzeScope(trackingFromHistory(res.history, res.checkedAt, res.refreshError ?? undefined));
    analyses.set(res, analysis);
  }
  return analysis;
}

/** Demo analyses, built once per issue and scenario. */
const demoAnalyses = new Map<string, ScopeAnalysis | null>();

function analysisFor(slug: string, issue: GitHubIssueRef, source: ScopeSource): ScopeAnalysis | null {
  if (import.meta.env.DEV && source === 'demo') {
    const scenario = chosenScenarios.get(issue.url) ?? 'normal';
    const key = `${issue.url}\n${scenario}`;
    if (!demoAnalyses.has(key)) {
      const load = demoScope(issue, scenario);
      demoAnalyses.set(key, load.status === 'ready' ? analyzeScope(load.tracking) : null);
    }
    return demoAnalyses.get(key) ?? null;
  }
  return analysisOfResponse(lastScope(slug, issue.url));
}

const POLL_MS = 4000;
const MAX_POLLS = 15;

/** Stores the server's cached scope, then polls while it refreshes stale data in the background. */
async function loadUntilFresh(slug: string, url: string) {
  const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
  let retried = false;
  for (let polls = 0; ; polls++) {
    const res = await requestScope(slug, url);
    if (res.status === 'error' && res.code === 403 && !retried) {
      // A URL edited moments ago may not be saved to the plan yet.
      retried = true;
      await wait(1500);
      continue;
    }
    // A failed poll keeps the ready scope already stored, and polling goes on.
    const kept = !replacesStoredScope(lastScope(slug, url), res);
    if (!kept) storeScope(slug, url, res);
    if (polls >= MAX_POLLS || (!kept && (res.status !== 'ready' || !res.refreshing))) return;
    await wait(POLL_MS);
  }
}

/** Calls `load(key)` once a key has stayed wanted for `settleMs`; a key no longer wanted cancels its wait.
 *  Each `want` call lists every key wanted now. */
export function settledLoader(load: (key: string) => void, settleMs = URL_SETTLE_MS) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    want(keys: Iterable<string>) {
      const wanted = new Set(keys);
      for (const [key, timer] of timers) {
        if (!wanted.has(key)) {
          clearTimeout(timer);
          timers.delete(key);
        }
      }
      for (const key of wanted) {
        if (timers.has(key)) continue;
        timers.set(key, setTimeout(() => {
          timers.delete(key);
          load(key);
        }, settleMs));
      }
    },
    cancel() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}

/** Scope for each active project linked to an issue the server can read.
 *  Each issue is loaded once per page; the server answers from its cache, and stale entries are polled until refreshed.
 *  `version` changes whenever any scope response is stored, including by the project editor. */
function useLinkedScope(slug: string, projects: Project[]) {
  const config = useScopeConfig();
  const [version, setVersion] = useState(0);
  useEffect(() => onScopeStored(() => setVersion(v => v + 1)), []);

  const linked = useMemo(
    () => projects.filter(p => !p.descoped).flatMap(project => {
      const src = scopeSourceFor(project.url, config);
      return src ? [{ project, ...src }] : [];
    }),
    [projects, config],
  );

  // Waits for a newly linked issue to settle, so typing its URL doesn't load every partial number.
  const loader = useRef<ReturnType<typeof settledLoader> | null>(null);
  loader.current ??= settledLoader(key => {
    if (requested.has(key)) return;
    requested.add(key);
    const [keySlug, url] = key.split('\n');
    void loadUntilFresh(keySlug, url);
  });
  useEffect(() => () => loader.current?.cancel(), []);

  useEffect(() => {
    const wanted: string[] = [];
    for (const { issue, source } of linked) {
      const key = `${slug}\n${issue.url}`;
      if (source !== 'github' || requested.has(key) || lastScope(slug, issue.url)) continue;
      wanted.push(key);
    }
    loader.current?.want(wanted);
  }, [slug, linked]);

  return { linked, version };
}

/** Projects whose linked GitHub issue is closed as completed. */
export function useDoneProjects(slug: string, projects: Project[]): Set<string> {
  const { linked, version } = useLinkedScope(slug, projects);
  return useMemo(() => {
    const done = new Set<string>();
    for (const { project, issue, source } of linked) {
      const res = source === 'github' ? lastScope(slug, issue.url) : undefined;
      if (res?.status === 'ready' && issueCompleted(res.history)) done.add(project.id);
    }
    return done;
    // `version` changes whenever a scope response is stored.
  }, [slug, linked, version]);
}

/** Scope forecasts for release cards, keyed like `ScheduledRelease.key`. */
export function useReleaseForecasts(slug: string, projects: Project[]): Map<string, ReleaseForecast> {
  const all = useLinkedScope(slug, projects);
  const { version } = all;
  const linked = useMemo(() => all.linked.filter(l => hasRelease(l.project)), [all.linked]);

  return useMemo(() => {
    const out = new Map<string, ReleaseForecast>();
    const analyses = new Map<string, ScopeAnalysis | null>();
    for (const { project, issue, source } of linked) {
      if (!analyses.has(issue.url)) analyses.set(issue.url, analysisFor(slug, issue, source));
      const analysis = analyses.get(issue.url);
      if (!analysis) continue;
      const add = (key: string, milestoneUrl: string | undefined, date: string) => {
        const f = releaseForecast(analysis, milestoneUrl, date);
        if (f) out.set(key, f);
      };
      if (project.releaseDate) add(project.id, undefined, project.releaseDate);
      for (const m of project.milestones ?? []) {
        if (m.releaseDate && m.url) add(`${project.id}:${m.id}`, m.url, m.releaseDate);
      }
    }
    return out;
    // `version` changes whenever a scope response is stored.
  }, [slug, linked, version]);
}
