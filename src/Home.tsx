import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isPlainLeftClick, navigate } from './router';
import type { PlanSummary } from './types';
import { VISITS_CHANGED_EVENT, forgetVisit, getVisited, restoreVisit, type VisitedRecord } from './visited';
import { UndoToast } from './Toast';
import { focusAfterRemoval } from './focusAfterRemoval';
import { clearedStatus, repeatSafeStatus } from './moveAnnouncement';
import { MAX_PLAN_NAME_LENGTH, planLabel } from './planName';
import { previewSlug } from './slugPreview';
import { editedLabel, editedTitle } from './editedTime';
import { CREATE_PLAN_FALLBACK, CreatePlanError, createPlanErrorMessage } from './createPlanError';
import { localISODate } from './useToday';
import { clearPendingDeletion, pendingDeletionMessage } from './deletePlan';

// Matches the server's cap on `GET /api/plans?slugs=`.
const MAX_CHECKED_SLUGS = 100;
const EDITED_TICK_MS = 60_000;
const REMOVE_RECENT_SELECTOR = '[data-remove-recent]';
const REMOVE_RECENT_TITLE = "Remove from this browser's recent plans. The plan isn't deleted, and opening it again brings it back.";

type RemovedRecent = { id: number; record: VisitedRecord; summary: PlanSummary; message: string };

async function loadPlans(): Promise<{ slugs: string[]; data: PlanSummary[] }> {
  const slugs = getVisited().slice(0, MAX_CHECKED_SLUGS).map(v => v.slug);
  const qs = slugs.length ? `?slugs=${encodeURIComponent(slugs.join(','))}` : '';
  const r = await fetch('/api/plans' + qs);
  if (!r.ok) throw new Error(String(r.status));
  return { slugs, data: await r.json() };
}

export function Home() {
  const [name, setName] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  // Visited slugs sent with the last successful load; only these can be judged deleted.
  const [checkedSlugs, setCheckedSlugs] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visited, setVisited] = useState(() => getVisited());
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [now, setNow] = useState(() => Date.now());
  // Numbers each plan list request, so only the newest one (initial, Retry or
  // visibility refresh) may update the list; an older one finishing late is ignored.
  const latestLoad = useRef(0);
  const hasPlans = useRef(false);
  const retryRef = useRef<HTMLButtonElement>(null);
  const firstPlanRef = useRef<HTMLAnchorElement>(null);
  const recentHeadingRef = useRef<HTMLHeadingElement>(null);
  // Set when a focused Retry is pressed: the row it sits in is replaced while
  // loading, which drops focus to the page, so focus follows the result instead.
  const focusAfterRetry = useRef(false);

  // The latest plan removed from Recent plans, offered back by the undo toast.
  const [removed, setRemoved] = useState<RemovedRecent | null>(null);
  const removedIdRef = useRef(0);
  const recentSectionRef = useRef<HTMLElement>(null);
  // Set by a Remove click: the index of the removed row, whose neighbor gets focus once it's gone.
  const focusRemovedIndex = useRef<number | null>(null);
  // Set by the toast's Undo with focus in the toast: the restored row's slug, whose remove button gets focus.
  const focusRestoredSlug = useRef<string | null>(null);
  // The toast isn't a live region; it's announced here, in a region that is always in the page.
  const [noticeStatus, setNoticeStatus] = useState('');
  // Delete plan… navigates here; Home confirms the deletion once.
  const [deletedMessage] = useState(() => pendingDeletionMessage());
  const [deletedShown, setDeletedShown] = useState(false);
  const [deletedStatus, setDeletedStatus] = useState('');
  useEffect(() => {
    if (!deletedMessage) return;
    clearPendingDeletion();
    setDeletedShown(true);
    setDeletedStatus(prev => repeatSafeStatus(prev, deletedMessage));
    const timer = setTimeout(() => {
      setDeletedShown(false);
      setDeletedStatus(prev => clearedStatus(prev, deletedMessage));
    }, 4000);
    return () => clearTimeout(timer);
  }, [deletedMessage]);

  useEffect(() => {
    let alive = true;
    const load = ++latestLoad.current;
    setLoadFailed(false);
    loadPlans()
      .then(({ slugs, data }) => {
        if (!alive || load !== latestLoad.current) return;
        hasPlans.current = true;
        setCheckedSlugs(slugs);
        setPlans(data);
      })
      .catch(() => { if (alive && load === latestLoad.current) setLoadFailed(true); });
    return () => { alive = false; };
  }, [reloadKey]);

  // Keeps "Edited 5m ago" current while Home stays open, and picks up edits made
  // elsewhere when the tab comes back (timers can be throttled while it's hidden).
  // The background reload keeps the current list and shows no error if it fails.
  useEffect(() => {
    let alive = true;
    const timer = setInterval(() => setNow(Date.now()), EDITED_TICK_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      const load = ++latestLoad.current;
      loadPlans()
        .then(({ slugs, data }) => {
          if (!alive || load !== latestLoad.current) return;
          hasPlans.current = true;
          setVisited(getVisited());
          setCheckedSlugs(slugs);
          setPlans(data);
          setLoadFailed(false);
        })
        // With no list shown yet (this refresh superseded the first load), say it failed.
        .catch(() => { if (alive && load === latestLoad.current && !hasPlans.current) setLoadFailed(true); });
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // A plan deleted from its page while its request was still running is forgotten after Home opened.
  useEffect(() => {
    const onVisitsChanged = () => setVisited(getVisited());
    window.addEventListener(VISITS_CHANGED_EVENT, onVisitsChanged);
    return () => window.removeEventListener(VISITS_CHANGED_EVENT, onVisitsChanged);
  }, []);

  const myPlans = useMemo(() => {
    if (!plans) return null;
    const visitedAtBySlug = new Map(visited.map(v => [v.slug, v.visitedAt]));
    return plans
      .filter(p => visitedAtBySlug.has(p.slug))
      .sort((a, b) => (visitedAtBySlug.get(b.slug) ?? 0) - (visitedAtBySlug.get(a.slug) ?? 0));
  }, [plans, visited]);

  const missingVisited = useMemo(() => {
    if (!plans) return [] as string[];
    const known = new Set(plans.map(p => p.slug));
    const visitedSlugs = new Set(visited.map(v => v.slug));
    return checkedSlugs.filter(s => visitedSlugs.has(s) && !known.has(s));
  }, [plans, visited, checkedSlugs]);

  useEffect(() => {
    if (missingVisited.length === 0) return;
    missingVisited.forEach(forgetVisit);
    setVisited(getVisited());
  }, [missingVisited]);

  useEffect(() => {
    if (!focusAfterRetry.current) return;
    if (plans === null && !loadFailed) return;
    focusAfterRetry.current = false;
    // Don't steal focus the user moved elsewhere while the list loaded.
    const active = document.activeElement;
    if (active && active !== document.body) return;
    if (plans === null) retryRef.current?.focus();
    else (firstPlanRef.current ?? recentHeadingRef.current)?.focus();
  }, [plans, loadFailed, myPlans]);

  const removeRecent = (p: PlanSummary, index: number) => {
    const record = visited.find(v => v.slug === p.slug);
    if (!record) return;
    forgetVisit(p.slug);
    setVisited(getVisited());
    focusRemovedIndex.current = index;
    setRemoved({ id: ++removedIdRef.current, record, summary: p, message: `Removed ${planLabel(p.name)} from recent plans` });
  };

  const undoRemove = (focusReturn?: { from: HTMLElement | null }) => {
    if (!removed) return;
    restoreVisit(removed.record);
    setVisited(getVisited());
    // A refresh since the removal no longer asked for this plan, so a plan outside the
    // server's most recent ones is missing from the list: put its row back, and drop a
    // refresh still in flight, which would replace the list without it.
    latestLoad.current++;
    const { summary } = removed;
    setPlans(prev => (prev && !prev.some(x => x.slug === summary.slug) ? [...prev, summary] : prev));
    focusRestoredSlug.current = focusReturn ? removed.record.slug : null;
    setRemoved(null);
  };
  const dismissRemoved = useCallback(() => setRemoved(null), []);

  useEffect(() => {
    const index = focusRemovedIndex.current;
    if (index !== null) {
      focusRemovedIndex.current = null;
      focusAfterRemoval(recentSectionRef.current, REMOVE_RECENT_SELECTOR, index, recentHeadingRef.current);
    }
    const slug = focusRestoredSlug.current;
    if (slug !== null) {
      focusRestoredSlug.current = null;
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      const buttons = recentSectionRef.current?.querySelectorAll<HTMLElement>(REMOVE_RECENT_SELECTOR) ?? [];
      (Array.from(buttons).find(b => b.dataset.removeRecent === slug) ?? recentHeadingRef.current)?.focus();
    }
  }, [myPlans]);

  const removedStatusRef = useRef('');
  useEffect(() => {
    if (removed) {
      const message = `${removed.message}. Undo available.`;
      removedStatusRef.current = message;
      setNoticeStatus(prev => repeatSafeStatus(prev, message));
    } else if (removedStatusRef.current) {
      const message = removedStatusRef.current;
      removedStatusRef.current = '';
      setNoticeStatus(prev => clearedStatus(prev, message));
    }
  }, [removed]);

  const trimmedName = name.trim();
  const takenSlugs = useMemo(() => new Set(plans?.map(p => p.slug)), [plans]);
  const slugPreview = trimmedName ? previewSlug(trimmedName, takenSlugs) : '';

  const create = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch('/api/plans', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // The browser's own date, so the first iteration starts on the creator's Monday.
        body: JSON.stringify({ name: name.trim(), today: localISODate(new Date()) }),
      });
      if (!r.ok) throw new CreatePlanError(createPlanErrorMessage(r.status, await r.text().catch(() => '')));
      const { slug } = await r.json();
      navigate('/' + slug);
    } catch (e) {
      // Network failures and unreadable success bodies get the generic line.
      setError(e instanceof CreatePlanError && e.message ? e.message : CREATE_PLAN_FALLBACK);
      setSubmitting(false);
      // The disabled Create button dropped focus to the page; put it back in the name field.
      nameRef.current?.focus();
    }
  };

  return (
    <div className="min-h-screen w-full">
      <div className="mx-auto flex min-h-screen max-w-2xl flex-col items-stretch gap-10 px-6 py-16">
        <header className="text-center">
          <h1 className="text-[28px] font-semibold tracking-tight text-ink-900">
            Orcanize
          </h1>
        </header>

        <main className="flex flex-col gap-10">
          <section className="rounded-2xl border border-ink-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.08)]">
            <label htmlFor="new-plan-name" className="mb-2 block text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-500">
              Create a new plan
            </label>
            <form
              onSubmit={e => { e.preventDefault(); create(); }}
              className="flex flex-col gap-3 sm:flex-row sm:items-center"
            >
              <input
                id="new-plan-name"
                ref={nameRef}
                autoFocus
                placeholder="e.g. Q4 Big Orca Plan"
                value={name}
                maxLength={MAX_PLAN_NAME_LENGTH}
                onChange={e => { setName(e.target.value); setError(null); }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'new-plan-error' : undefined}
                className="min-w-0 flex-1 rounded-lg border border-ink-200 bg-white px-3.5 py-2.5 text-[15px] outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
              />
              <button
                type="submit"
                disabled={!name.trim() || submitting}
                className="inline-flex h-[42px] items-center justify-center gap-1 rounded-lg bg-gradient-to-b from-brand-600 to-[#6d28d9] px-5 text-[14px] font-semibold text-[#fff] shadow-sm transition enabled:hover:from-[#6d28d9] enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? 'Creating…' : 'Create plan'}
              </button>
            </form>
            {slugPreview && (
              <div className="mt-2.5 text-[12px] text-ink-500">
                URL preview: <span className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-ink-700 [overflow-wrap:anywhere] box-decoration-clone">/{slugPreview}</span>
              </div>
            )}
            {error && (
              <div id="new-plan-error" role="alert" className="mt-2.5 text-[12px] text-rose-600 dark:text-rose-400">{error}</div>
            )}
          </section>

          <section ref={recentSectionRef}>
            <h2 ref={recentHeadingRef} tabIndex={-1} className="mb-3 outline-none text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-500">
              Recent plans
            </h2>
            <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm">
              {plans === null && loadFailed && (
                <div className="flex items-center justify-center gap-3 px-5 py-6 text-[13px] text-rose-600 dark:text-rose-400">
                  <span role="alert">Couldn't load plans.</span>
                  <button
                    ref={retryRef}
                    type="button"
                    onClick={e => {
                      focusAfterRetry.current = document.activeElement === e.currentTarget;
                      // Cleared here, not only in the load effect, so the focus effect
                      // doesn't see this render's stale failure and refocus at once.
                      setLoadFailed(false);
                      setReloadKey(k => k + 1);
                    }}
                    className="rounded-md border border-ink-200 px-2.5 py-1 font-medium text-ink-700 transition hover:bg-ink-50"
                  >
                    Retry
                  </button>
                </div>
              )}
              {plans === null && !loadFailed && (
                <div role="status" className="px-5 py-6 text-center text-[13px] text-ink-500">Loading…</div>
              )}
              {myPlans && myPlans.length === 0 && (
                <div className="px-5 py-8 text-center text-[13px] text-ink-500">
                  No recent plans. Plans you open will show up here.
                </div>
              )}
              {myPlans && myPlans.length > 0 && (
                <ul className="divide-y divide-ink-100">
                  {myPlans.map((p, i) => (
                    <li key={p.slug} className="flex items-stretch">
                      <a
                        ref={i === 0 ? firstPlanRef : undefined}
                        href={'/' + p.slug}
                        onClick={e => {
                          if (!isPlainLeftClick(e)) return;
                          e.preventDefault();
                          navigate('/' + p.slug);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-5 pr-2 transition hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className={'truncate text-[14px] font-medium ' + (p.name?.trim() ? 'text-ink-900' : 'italic text-ink-500')}
                            title={planLabel(p.name)}
                          >
                            {planLabel(p.name)}
                          </div>
                          <div className="truncate font-mono text-[11px] text-ink-500" title={'/' + p.slug}>/{p.slug}</div>
                        </div>
                        <div className="shrink-0 text-[12px] text-ink-500" title={editedTitle(p.updated_at)}>
                          {editedLabel(p.updated_at, now)}
                        </div>
                      </a>
                      <button
                        type="button"
                        data-remove-recent={p.slug}
                        onClick={() => removeRecent(p, i)}
                        aria-label={`Remove ${planLabel(p.name)} from recent plans`}
                        title={REMOVE_RECENT_TITLE}
                        className="flex w-11 shrink-0 items-center justify-center text-[16px] leading-none text-ink-500 transition hover:bg-ink-50 hover:text-ink-700 focus-visible:bg-ink-50 focus-visible:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
                      >
                        <span aria-hidden="true">×</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
          <span role="status" className="sr-only" data-testid="notice-status">{noticeStatus}</span>
          <span role="status" className="sr-only" data-testid="deleted-status">{deletedStatus}</span>
          <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-[5vw] [&>*]:pointer-events-auto">
            {deletedShown && deletedMessage && (
              <span aria-hidden="true" data-testid="deleted-plan" className="anim-pop-in block h-6 max-w-full truncate rounded-full leading-6 bg-emerald-100 px-2 dark:bg-emerald-50 text-[11px] font-medium text-emerald-700">
                {deletedMessage}
              </span>
            )}
            {removed && (
              <UndoToast
                id={removed.id}
                message={removed.message}
                onUndo={undoRemove}
                onDismiss={dismissRemoved}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
