import { useEffect, useState } from 'react';
import { parseGitHubIssueUrl, type GitHubIssueRef, type ScopeHistory } from './scope';
import { isDemoIssue } from './scopeDemo';
import { planAuthHeaders } from './usePlan';

/** Whether the server can read GitHub, and which repos it may read. */
export type ScopeConfig = { enabled: boolean; repos: string[] };

export type ScopeSource = 'demo' | 'github';

/** Where a project's scope comes from: demo data for the fictional demo issues (dev
 *  builds only), GitHub for issues in repos the server can read, otherwise nowhere. */
export function scopeSourceFor(
  url: string | undefined,
  config: ScopeConfig | null,
): { issue: GitHubIssueRef; source: ScopeSource } | null {
  const issue = parseGitHubIssueUrl(url);
  if (!issue) return null;
  // `env` is undefined outside Vite (e.g. under node --test).
  if (import.meta.env?.DEV && isDemoIssue(issue)) return { issue, source: 'demo' };
  const repo = `${issue.owner}/${issue.repo}`.toLowerCase();
  if (config?.enabled && (config.repos.length === 0 || config.repos.includes(repo))) return { issue, source: 'github' };
  return null;
}

const DISABLED: ScopeConfig = { enabled: false, repos: [] };

let config: ScopeConfig | null = null;
const configRequest: Promise<ScopeConfig> = fetch('/api/config')
  .then(r => (r.ok ? r.json() : null))
  .then(body => (config = body?.scope ?? DISABLED))
  .catch(() => (config = DISABLED));

/** Server-side GitHub access, loaded once per page. Null until known. */
export function useScopeConfig(): ScopeConfig | null {
  const [value, setValue] = useState(config);
  useEffect(() => {
    if (!value) configRequest.then(setValue);
  }, [value]);
  return value;
}

export type ScopeResponse =
  | {
      status: 'ready';
      history: ScopeHistory;
      checkedAt: string;
      refreshError: { at: string; message: string } | null;
      /** A background refresh is running; ask again shortly for newer data. */
      refreshing: boolean;
    }
  | { status: 'unreadable'; at: string }
  | { status: 'error'; message: string; code?: number; refreshing?: boolean };

/** Last response per plan and issue, shared by the project editor and the week header's
 *  release list (`WeekReleases`). */
const responses = new Map<string, ScopeResponse>();
const listeners = new Set<() => void>();
const responseKey = (slug: string, url: string) => `${slug}\n${url}`;

/** Wait after a linked issue URL changes before loading its scope, so typing a URL doesn't load every partial number. */
export const URL_SETTLE_MS = 700;

export const lastScope = (slug: string, url: string) => responses.get(responseKey(slug, url));

export function storeScope(slug: string, url: string, res: ScopeResponse) {
  responses.set(responseKey(slug, url), res);
  listeners.forEach(l => l());
}

/** Whether a polled response should replace the stored one: an error never replaces ready scope already stored. */
export const replacesStoredScope = (stored: ScopeResponse | undefined, res: ScopeResponse) =>
  !(res.status === 'error' && stored?.status === 'ready');

/** What to do with a polled scope response, after `polls` earlier polls: store it unless ready scope is stored
 *  and it failed (that stored scope is kept), and poll again, while polls remain, when the kept scope or the
 *  ready response is still refreshing. Shared by the project editor's scope view and the release forecasts. */
export function scopePollStep(stored: ScopeResponse | undefined, res: ScopeResponse, polls: number, maxPolls: number) {
  const store = replacesStoredScope(stored, res);
  const again = polls < maxPolls && (!store || (res.status === 'ready' && res.refreshing));
  return { store, again };
}

/** What the project editor's scope view shows after a poll: the response, or the stored ready scope it didn't
 *  replace. Once polling stops, nothing will update it, so a still-refreshing scope is shown as settled and
 *  Refresh can try again. */
export function polledScope(stored: ScopeResponse | undefined, res: ScopeResponse, store: boolean, again: boolean): ScopeResponse {
  const shown = store ? res : stored ?? res;
  return !again && shown.status === 'ready' && shown.refreshing ? { ...shown, refreshing: false } : shown;
}

export function onScopeStored(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const SERVER_ERRORS: Record<number, string> = {
  401: 'Unlock this plan to see scope.',
  403: "This plan doesn't link to that issue, or the planner isn't allowed to read its repo.",
  503: "The planner isn't connected to GitHub.",
};

export async function requestScope(slug: string, url: string, refresh = false): Promise<ScopeResponse> {
  const path = `/api/plans/${encodeURIComponent(slug)}/scope${refresh ? '/refresh' : ''}?url=${encodeURIComponent(url)}`;
  let res: Response;
  try {
    res = await fetch(path, { method: refresh ? 'POST' : 'GET', headers: planAuthHeaders(slug) });
  } catch {
    return { status: 'error', message: "Couldn't reach the planner's server." };
  }
  if (res.ok) return res.json();
  return {
    status: 'error',
    code: res.status,
    message: SERVER_ERRORS[res.status] ?? `The planner's server returned HTTP ${res.status}.`,
  };
}
