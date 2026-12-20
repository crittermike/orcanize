import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useId } from 'react';
import { COLLAPSED_ITERATIONS_KEY, collapsedIdsIn, hasCollapsedEntry } from './collapsedIterations';
import { createPortal } from 'react-dom';
import { isPlainLeftClick, isPlanPath, navigate, replaceSlug } from './router';
import { usePlan, type ConnState, type PasswordError } from './usePlan';
import {
  CapacityBars,
  DEFAULT_BUFFERS,
  DescopedDrawer,
  PrioritizationTable,
  QuarterModal,
  ensureQuarter,
} from './Capacity';
import { exportPlanMarkdown } from './exportMarkdown';
import { exportReleasesIcs } from './exportIcs';
import { exportAllocationCsv, noAllocationMessage } from './exportCsv';
import { withPersonMoved, withProjectMovedToIndex } from './reorder';
import { FR_ID, PTO_ID, UNAVAILABLE_ID, activeProjects, addProjectToList, deriveCapacity, DEFAULT_QUARTER, fitCutoffIndex, isSentinel, milestoneWeeks, restoreProjectInList } from './capacityShared';
import { ProjectEditModal, type ProjectEditField } from './ProjectModal';
import { LoadError, OFFLINE_MESSAGE, OfflineBanner, useOffline } from './ConnectionStatus';
import { presenceLabel } from './offline';
import { useDoneProjects, useReleaseForecasts } from './releaseForecasts';
import {
  milestoneLabel,
  milestoneOf,
  syncGitHubMilestones,
  releasesByWeek as groupReleasesByWeek,
  removeMilestone as removeMilestoneFromState,
  projectLabel,
  filterPickerProjects,
  pickerEnterChoice,
  noReleasesMessage,
  sameSlot,
  setAssignmentMilestone as setAssignmentMilestoneInState,
  isChartCell,
  withAssignmentAdded,
  withAssignmentMoved,
  type ScheduledRelease,
} from './milestones';
import type { Assignment, Milestone, PlanState, Project } from './types';
import type { TargetStatus } from './scope';
import { UndoToast } from './Toast';
import { CopyMarkdownDialog } from './CopyMarkdownDialog';
import { addedPastIterationMessage, canUndoToast, duplicatedIterationMessage, removedBufferMessage, removedIterationMessage, removedMilestoneMessage, toastName, type UndoToast as UndoToastState } from './undoToast';
import { reapplyEntry, recordLocalEdit, revertEntry, startEntry, type UndoEntry } from './undoHistory';
import { cellAssignments, indexAssignments, personAssignments } from './assignmentIndex';
import { layoutRuns, type PersonLanes, type RunLayout, type RunSlot } from './runs';
import { summarizeIterationAssignments, type CollapsedAssignmentSummary } from './collapsedSummary';
import { assignmentLabel, cellLabel } from './cellLabel';
import { completeDateInput, currentWeekId as findCurrentWeekId, shiftedDay, startDateTitle, withIterationStart } from './weeks';
import { useToday } from './useToday';
import { darkBgFor, darkInkFor, fillVars, inkFor, nextProjectColor } from './palette';
import { safeHref } from './safeHref';
import { openLinkLabel, openLinkTitle } from './openLink';
import { describeRelease } from './releaseLabel';
import { fmtReleaseDate } from './releaseDate';
import { MAX_PLAN_NAME_LENGTH, planLabel } from './planName';
import { useDocumentTitle } from './useDocumentTitle';
import { useModalFocus } from './useModalFocus';
import { focusAfterRemoval } from './focusAfterRemoval';
import { changesDiscreteField, MILESTONE_TEXT_FIELDS, PROJECT_TEXT_FIELDS, textEditChanged } from './undoFields';
import { NEXT_QUARTER_TOO_LATE_MESSAGE, nextQuarterName, nextQuarterState } from './nextQuarter';
import { CreatePlanError, DUPLICATE_PLAN_FALLBACK, NEXT_QUARTER_FALLBACK, createPlanErrorMessage } from './createPlanError';
import { duplicatePlanName, duplicatePlanState } from './duplicatePlan';
import { confirmsDelete, deleteMismatchMessage, deletePlanErrorMessage, deletePlanPrompt, type DeletePlanError } from './deletePlan';
import { clearPendingRename, hasPendingRename, notePendingRename, parseSlugInput, renamedUrlMessage, SLUG_RULE_MESSAGE } from './slugInput';
import { reservedSlugMessage } from './slugPreview';
import { personLabel } from './personLabel';
import { pastedNames, pastedPeopleMessage } from './pasteNames';
import { clearedStatus, movedMessage, repeatSafeStatus } from './moveAnnouncement';
import { passwordSavedMessage, type PasswordDialogMode } from './passwordSaved';
import { placePopover } from './popoverPosition';
import { isImeEnter, isPlainEscape } from './ime';
import { matchSentinelPick } from './sentinelPick';
import { useCloseOnScroll } from './useCloseOnScroll';
import { findBareUrl, findMarkdownLink, plainNoteText } from './noteLinks';
import { browserPlatform, isApplePlatform, isTextEntryTarget, shortcutKey, undoShortcuts } from './shortcuts';
import { DARK_MODE_KEY, applyDarkMode, readDarkMode } from './darkMode';
import {
  DEFAULT_PANEL,
  PANEL_KEY_STEP,
  PANEL_MIN_HEIGHT,
  clampPanelHeight,
  panelMaxHeight,
  parsePanelPrefs,
  type PanelPrefs,
} from './panelPrefs';

type ID = string;

type Person = { id: ID; name: string };
type Iteration = { id: ID; startDate: string; goal?: string };

type Buffer = { id: ID; label: string; pct: number; note?: string };
type Quarter = {
  engineers: number;
  engineersNote?: string;
  weeksInQuarter: number;
  firstResponderWeeks: number;
  weeksPerEM: number;
  buffers: Buffer[];
};

type State = {
  title: string;
  people: Person[];
  projects: Project[];
  iterations: Iteration[];
  assignments: Assignment[];
  weekNotes?: Record<string, string>;
  quarter?: Quarter;
};

const PANEL_KEY = 'gantt-maker-panel-v1';
const TRANSPOSED_KEY = 'gantt-maker-transposed-v1';
const COPIED_MESSAGE = 'Copied!';


const uid = () => Math.random().toString(36).slice(2, 10);

/* ---------- PTO sentinel ----------
 * PTO is an assignment kind that isn't a project. We model it by reserving a
 * fixed "project id" so it flows through the same Assignment record without
 * touching state.projects (so it never shows up in the projects table or
 * planned-eng-weeks counts).
 */
const PTO_PROJECT: Project = {
  id: PTO_ID,
  name: 'PTO',
  color: '#e2e8f0',
  driId: null,
};
const isPto = (id: ID) => id === PTO_ID;

/* ---------- First Responder sentinel ----------
 * Like PTO: a person-week reserved for on-call/first-responder duty rather
 * than project work. Capacity already deducts `quarter.firstResponderWeeks`,
 * so FR assignments are excluded from `plannedByProject` to avoid
 * double-counting (see capacityShared.ts).
 */
const FR_PROJECT: Project = {
  id: FR_ID,
  name: 'First responder',
  color: '#fef3c7',
  driId: null,
};
const isFR = (id: ID) => id === FR_ID;

/* ---------- Unavailable sentinel ----------
 * Like PTO but means the person isn't on the team yet (or has left).
 * Visually distinct: solid grey, "N/A" label.
 */
const UNAVAILABLE_PROJECT: Project = {
  id: UNAVAILABLE_ID,
  name: 'N/A',
  color: '#94a3b8',
  driId: null,
};
const isUnavailable = (id: ID) => id === UNAVAILABLE_ID;

const lookupProject = (
  projectsById: Record<ID, Project>,
  id: ID,
): Project | undefined =>
  isPto(id)
    ? PTO_PROJECT
    : isFR(id)
    ? FR_PROJECT
    : isUnavailable(id)
    ? UNAVAILABLE_PROJECT
    : projectsById[id];

/* ---------- date helpers ---------- */
const parseISODate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(y, m - 1, d);
  date.setHours(0, 0, 0, 0);
  return date;
};
const toISODate = (d: Date) =>
  `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => {
  const date = new Date(d);
  date.setDate(date.getDate() + n);
  return date;
};
const mondayOf = (d: Date) => {
  const day = d.getDay();
  return addDays(d, day === 0 ? -6 : 1 - day);
};
const weekLabel = (monday: Date) => {
  const fri = addDays(monday, 4);
  const m1 = monday.toLocaleString('en-US', { month: 'short' });
  const m2 = fri.toLocaleString('en-US', { month: 'short' });
  return m1 === m2
    ? `${m1} ${monday.getDate()}–${fri.getDate()}`
    : `${m1} ${monday.getDate()}–${m2} ${fri.getDate()}`;
};

type IterationTone = 'past' | 'current' | 'future';

const startOfToday = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};

const iterationTone = (iter: Iteration, today: Date): IterationTone => {
  const start = parseISODate(iter.startDate);
  const end = addDays(start, 14);
  if (today >= start && today < end) return 'current';
  if (today >= end) return 'past';
  return 'future';
};

const readCollapsedIterationIds = (slug: string): Set<ID> => {
  try {
    return collapsedIdsIn(localStorage.getItem(COLLAPSED_ITERATIONS_KEY), slug);
  } catch {
    return new Set();
  }
};

const hasStoredCollapsedIds = (slug: string): boolean => {
  try {
    return hasCollapsedEntry(localStorage.getItem(COLLAPSED_ITERATIONS_KEY), slug);
  } catch {
    return false;
  }
};

const writeCollapsedIterationIds = (slug: string, ids: ID[]) => {
  try {
    const raw = localStorage.getItem(COLLAPSED_ITERATIONS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const bySlug =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : {};
    localStorage.setItem(COLLAPSED_ITERATIONS_KEY, JSON.stringify({ ...bySlug, [slug]: ids }));
  } catch {}
};

type WeekInfo = { id: string; label: string; startDate: string; iterationId: ID; index: 0 | 1 };

const weeksOfIteration = (iter: Iteration): WeekInfo[] => {
  const start = parseISODate(iter.startDate);
  return [0, 1].map(i => ({
    id: `${iter.id}:${i}`,
    label: weekLabel(addDays(start, i * 7)),
    startDate: toISODate(addDays(start, i * 7)),
    iterationId: iter.id,
    index: i as 0 | 1,
  }));
};

const iterationDateRange = (iter: Iteration): string => {
  const start = parseISODate(iter.startDate);
  const end = addDays(start, 11); // Friday of 2nd week
  const m1 = start.toLocaleString('en-US', { month: 'short' });
  const m2 = end.toLocaleString('en-US', { month: 'short' });
  return m1 === m2
    ? `${m1} ${start.getDate()}–${end.getDate()}`
    : `${m1} ${start.getDate()}–${m2} ${end.getDate()}`;
};

const collectIterationNotes = (
  weekNotes: Record<string, string> | undefined,
  weeks: WeekInfo[],
): string[] => {
  if (!weekNotes) return [];
  const out: string[] = [];
  for (const w of weeks) {
    const t = (weekNotes[w.id] ?? '').trim();
    if (t) out.push(t);
  }
  return out;
};

/* ---------- seed ---------- */

/* ============================================================ */

export default function Plan({ slug, projectId }: { slug: string; projectId?: string }) {
  const {
    state: liveState,
    setState: setLiveState,
    conn,
    peers,
    passwordRequired,
    planName,
    hasPassword,
    loadFailed,
    retryLoad,
    submitPassword,
    changePassword,
    renameSlug,
    deletePlan,
  } = usePlan(slug);
  // Keeps `LoadError` (and its focused Retry button) mounted while a retry runs.
  const [retrying, setRetrying] = useState(false);
  const [loadFailures, setLoadFailures] = useState(0);
  useEffect(() => {
    if (!loadFailed) return;
    setRetrying(false);
    setLoadFailures(n => n + 1);
  }, [loadFailed]);
  useEffect(() => {
    if (liveState || passwordRequired || conn === 'missing') setRetrying(false);
  }, [liveState, passwordRequired, conn]);

  if (conn === 'missing') return <PlanNotFound slug={slug} />;

  if (passwordRequired) {
    return <UnlockPrompt slug={slug} name={planName} onSubmit={submitPassword} />;
  }

  if ((loadFailed || retrying) && !liveState) {
    return (
      <LoadError
        retrying={retrying && !loadFailed}
        attempt={loadFailures}
        onRetry={() => {
          setRetrying(true);
          retryLoad();
        }}
      />
    );
  }

  if (!liveState) {
    return (
      <div role="status" className="flex h-screen w-screen items-center justify-center text-[13px] text-ink-500">
        Loading…
      </div>
    );
  }

  return (
    <PlanView
      slug={slug}
      initialProjectId={projectId}
      state={liveState}
      setState={setLiveState}
      conn={conn}
      peers={peers}
      hasPassword={hasPassword}
      changePassword={changePassword}
      renameSlug={renameSlug}
      deletePlan={deletePlan}
    />
  );
}

function PlanNotFound({ slug }: { slug: string }) {
  useDocumentTitle('Plan not found');
  return (
    <main className="flex h-screen w-screen items-center justify-center p-6">
      <div className="max-w-md rounded-2xl border border-ink-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-[20px] font-semibold text-ink-900">Plan not found</h1>
        <p className="mt-2 text-[13px] text-ink-500">
          No plan exists at <span className="font-mono [overflow-wrap:anywhere]">/{slug}</span>.
        </p>
        <a
          href="/"
          className="mt-5 inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 text-[13px] font-semibold text-[#fff] shadow-sm transition hover:bg-[#6d28d9] active:scale-[0.98]"
          onClick={(e) => {
            if (!isPlainLeftClick(e)) return;
            e.preventDefault();
            navigate('/');
          }}
        >
          ← Back to plans
        </a>
      </div>
    </main>
  );
}

function UnlockPrompt({
  slug,
  name,
  onSubmit,
}: {
  slug: string;
  name: string | null;
  onSubmit: (pw: string) => Promise<{ ok: true } | { ok: false; error: PasswordError; message?: string }>;
}) {
  useDocumentTitle(name?.trim() || slug);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw || submitting) return;
    setSubmitting(true);
    setErr(null);
    const result = await onSubmit(pw);
    setSubmitting(false);
    if (!result.ok) {
      if (result.error === 'wrong_password') setErr('Wrong password.');
      else if (result.error === 'too_many_attempts') setErr(result.message ?? 'Too many attempts. Wait a minute and try again.');
      else setErr(result.message ?? 'Something went wrong. Try again.');
      setPw('');
      // The disabled Unlock button dropped focus to the page; put it back in the field.
      inputRef.current?.focus();
    }
  };

  return (
    <main className="flex h-screen w-screen items-center justify-center bg-ink-50 p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-ink-200 bg-white p-8 shadow-xl shadow-backdrop/10"
      >
        <div className="mb-1 flex items-center gap-2 text-ink-500">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
            <path d="M5 7V5a3 3 0 1 1 6 0v2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em]">Password required</span>
        </div>
        <h1 className="text-[18px] font-semibold text-ink-900 [overflow-wrap:anywhere]">
          {name || slug}
        </h1>
        <p className="mt-1 text-[12.5px] text-ink-500">
          This plan is password-protected. Enter the password to view and edit.
        </p>

        <label className="mt-5 block">
          <span className="sr-only">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            ref={inputRef}
            value={pw}
            onChange={e => setPw(e.target.value)}
            placeholder="Password"
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? 'unlock-error' : undefined}
            className="block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
          />
        </label>
        {err && (
          <div id="unlock-error" role="alert" className="mt-2 rounded-md bg-rose-50 px-2.5 py-1.5 text-[12px] text-rose-700">{err}</div>
        )}

        <button
          type="submit"
          disabled={submitting || !pw}
          className="mt-4 inline-flex h-9 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-[13px] font-semibold text-[#fff] shadow-sm transition hover:bg-[#6d28d9] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? 'Unlocking…' : 'Unlock'}
        </button>
        <a
          href="/"
          onClick={(e) => {
            if (!isPlainLeftClick(e)) return;
            e.preventDefault();
            navigate('/');
          }}
          className="mt-2 inline-flex h-8 w-full items-center justify-center rounded-lg text-[12px] font-medium text-ink-500 transition hover:bg-ink-100 hover:text-ink-700"
        >
          ← Back to plans
        </a>
      </form>
    </main>
  );
}

function PlanView({
  slug,
  initialProjectId,
  state,
  setState: setPlanState,
  conn,
  peers,
  hasPassword,
  changePassword,
  renameSlug,
  deletePlan,
}: {
  slug: string;
  /** Project to open on load, from a /<slug>/p/<projectId> link. */
  initialProjectId?: ID;
  state: State;
  setState: (updater: (s: State) => State) => void;
  conn: ConnState;
  peers: number;
  hasPassword: boolean;
  changePassword: (args: { currentPassword?: string; newPassword: string | null }) => Promise<
    { ok: true } | { ok: false; error: PasswordError; message?: string }
  >;
  renameSlug: (newSlug: string) => Promise<
    { ok: true } | { ok: false; error: 'slug_exists' | 'invalid_slug' | 'auth_required' | 'missing' | 'unknown' }
  >;
  deletePlan: () => Promise<{ ok: true; replaced: boolean } | { ok: false; error: DeletePlanError }>;
}) {
  useDocumentTitle(planLabel(state.title));

  const projectsById = useMemo(
    () => Object.fromEntries(state.projects.map(p => [p.id, p])),
    [state.projects],
  );
  const peopleById = useMemo(
    () => Object.fromEntries(state.people.map(p => [p.id, p])),
    [state.people],
  );
  const allWeeks = useMemo(
    () => state.iterations.flatMap(weeksOfIteration),
    [state.iterations],
  );
  const releaseForecasts = useReleaseForecasts(slug, state.projects);
  const doneProjectIds = useDoneProjects(slug, state.projects);
  const releasesByWeek = useMemo(
    () => groupReleasesByWeek(state.projects, allWeeks, releaseForecasts),
    [state.projects, allWeeks, releaseForecasts],
  );
  const today = useToday();
  const iterationToneById = useMemo(() => {
    const todayDate = parseISODate(today);
    const tones: Record<ID, IterationTone> = {};
    for (const iter of state.iterations) {
      tones[iter.id] = iterationTone(iter, todayDate);
    }
    return tones;
  }, [state.iterations, today]);
  const currentIterationId = useMemo<ID | null>(
    () => state.iterations.find(iter => iterationToneById[iter.id] === 'current')?.id ?? null,
    [iterationToneById, state.iterations],
  );
  const currentWeekId = useMemo(
    () => findCurrentWeekId(allWeeks, today),
    [allWeeks, today],
  );
  const cap = useMemo(() => deriveCapacity(state), [state]);

  /* ---------- undo / redo ---------- */
  const UNDO_CAP = 50;
  const stateRef = useRef(state);
  stateRef.current = state;
  const undoStackRef = useRef<UndoEntry[]>([]);
  const redoStackRef = useRef<UndoEntry[]>([]);
  const [undoLen, setUndoLen] = useState(0);
  const [redoLen, setRedoLen] = useState(0);
  const toolbarUndoRef = useRef<HTMLButtonElement>(null);
  const toolbarRedoRef = useRef<HTMLButtonElement>(null);
  // A focused toolbar Undo / Redo that empties its stack is disabled, which drops focus to the
  // page; focus moves to the other button instead.
  const toolbarFocusAfterRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const target = toolbarFocusAfterRef.current;
    toolbarFocusAfterRef.current = null;
    if (target?.isConnected && !target.disabled) target.focus();
  }, [undoLen, redoLen]);
  // Undo reverts only this tab's edits: local updates are recorded into the open entry
  // (the one started this tick, else the focused text field's), and undo/redo merge the
  // entry's change onto the current plan, so collaborators' edits made since are kept.
  const tickEntryRef = useRef<UndoEntry | null>(null);
  const textEntryRef = useRef<UndoEntry | null>(null);
  const recordThisTick = useCallback((entry: UndoEntry) => {
    tickEntryRef.current = entry;
    queueMicrotask(() => {
      if (tickEntryRef.current === entry) tickEntryRef.current = null;
    });
  }, []);
  const setState = useCallback((updater: (s: State) => State) => {
    const entry = tickEntryRef.current ?? textEntryRef.current;
    if (!entry) {
      setPlanState(updater);
      return;
    }
    setPlanState(s => {
      const next = updater(s);
      if (next !== s) Object.assign(entry, recordLocalEdit(entry, s, next));
      return next;
    });
  }, [setPlanState]);

  const pushEntry = useCallback((entry: UndoEntry) => {
    const stack = undoStackRef.current;
    stack.push(entry);
    if (stack.length > UNDO_CAP) stack.splice(0, stack.length - UNDO_CAP);
    redoStackRef.current = [];
    setUndoLen(stack.length);
    setRedoLen(0);
  }, []);

  // Start an undo step for the edit made right after this call
  const pushUndo = useCallback(() => {
    const entry = startEntry(stateRef.current);
    pushEntry(entry);
    recordThisTick(entry);
    return entry;
  }, [pushEntry, recordThisTick]);

  const undo = useCallback(() => {
    const stack = undoStackRef.current;
    const entry = stack.pop();
    if (!entry) return;
    // Redo replays what this undo actually did, so edits others made in between stay.
    const redoEntry = startEntry(stateRef.current);
    redoStackRef.current.push(redoEntry);
    setPlanState(s => {
      const next = revertEntry(entry, s);
      Object.assign(redoEntry, { before: next, after: s });
      return next;
    });
    if (stack.length === 0 && document.activeElement === toolbarUndoRef.current) toolbarFocusAfterRef.current = toolbarRedoRef.current;
    setUndoLen(stack.length);
    setRedoLen(redoStackRef.current.length);
  }, [setPlanState]);

  const redo = useCallback(() => {
    const stack = redoStackRef.current;
    const entry = stack.pop();
    if (!entry) return;
    const undoEntry = startEntry(stateRef.current);
    undoStackRef.current.push(undoEntry);
    setPlanState(s => {
      const next = reapplyEntry(entry, s);
      Object.assign(undoEntry, { before: s, after: next });
      return next;
    });
    if (stack.length === 0 && document.activeElement === toolbarRedoRef.current) toolbarFocusAfterRef.current = toolbarUndoRef.current;
    setUndoLen(undoStackRef.current.length);
    setRedoLen(stack.length);
  }, [setPlanState]);

  // Destructive actions apply immediately; this toast offers to undo the latest one.
  const [undoToast, setUndoToast] = useState<UndoToastState<UndoEntry> | null>(null);
  const undoToastIdRef = useRef(0);
  // Toasts and the offline banner are announced here, in a region that is always in the page:
  // screen readers often skip a live region mounted together with its text.
  const [noticeStatus, setNoticeStatus] = useState('');
  const showUndoToast = (message: string) => {
    const checkpoint = undoStackRef.current[undoStackRef.current.length - 1];
    setUndoToast({ id: ++undoToastIdRef.current, message, checkpoint });
  };
  // Announced whenever the toast is shown with its Undo (again after undoing a later edit), and
  // cleared once it's gone, unless a newer message replaced it.
  const undoToastId = undoToast?.id;
  const undoToastShown = !!undoToast && canUndoToast(undoStackRef.current, undoToast);
  const toastStatusRef = useRef('');
  useEffect(() => {
    if (undoToastShown && undoToast) {
      const message = `${undoToast.message}. Undo available.`;
      toastStatusRef.current = message;
      setNoticeStatus(prev => repeatSafeStatus(prev, message));
    } else if (toastStatusRef.current) {
      const message = toastStatusRef.current;
      toastStatusRef.current = '';
      setNoticeStatus(prev => clearedStatus(prev, message));
    }
  }, [undoToastId, undoToastShown]);
  const offline = useOffline(conn);
  useEffect(() => {
    setNoticeStatus(prev => offline ? repeatSafeStatus(prev, OFFLINE_MESSAGE) : clearedStatus(prev, OFFLINE_MESSAGE));
  }, [offline]);
  const dismissUndoToast = useCallback(() => setUndoToast(null), []);
  // Where focus goes once the toast, and its focused Undo button, unmount.
  const toastFocusReturnRef = useRef<{ from: HTMLElement | null } | null>(null);
  const undoFromToast = (focusReturn?: { from: HTMLElement | null }) => {
    toastFocusReturnRef.current = focusReturn ?? null;
    if (canUndoToast(undoStackRef.current, undoToast)) undo();
    setUndoToast(null);
  };
  useEffect(() => {
    const focusReturn = toastFocusReturnRef.current;
    if (!focusReturn || undoToast) return;
    toastFocusReturnRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    for (const el of [focusReturn.from, toolbarUndoRef.current, toolbarRedoRef.current]) {
      if (!el?.isConnected) continue;
      el.focus();
      if (document.activeElement === el) return;
    }
  }, [undoToast]);

  // For text fields: one undo step per focused edit, recorded on blur if it changed the plan
  const onTextFocus = useCallback(() => {
    textEntryRef.current = startEntry(stateRef.current);
  }, []);
  const onTextBlur = useCallback(() => {
    const entry = textEntryRef.current;
    textEntryRef.current = null;
    if (entry && textEditChanged(entry.before, entry.after)) pushEntry(entry);
  }, [pushEntry]);
  // A plan name left blank goes back to the name it had on focus, with no undo step.
  const onTitleBlur = useCallback(() => {
    const entry = textEntryRef.current;
    if (!entry || stateRef.current.title.trim()) {
      onTextBlur();
      return;
    }
    textEntryRef.current = null;
    const title = entry.before.title;
    setPlanState(s => (s.title === title ? s : { ...s, title }));
  }, [onTextBlur, setPlanState]);

  // For number fields: one undo step per focused edit, started before its first change
  const numberEditRef = useRef<{ active: boolean; entry: UndoEntry | null }>({ active: false, entry: null });
  const onNumberFocus = useCallback(() => {
    numberEditRef.current = { active: true, entry: null };
  }, []);
  const onNumberBlur = useCallback(() => {
    numberEditRef.current = { active: false, entry: null };
  }, []);
  const numberEditCheckpoint = () => {
    const edit = numberEditRef.current;
    const stack = undoStackRef.current;
    if (edit.active && edit.entry && stack[stack.length - 1] === edit.entry) {
      recordThisTick(edit.entry);
      return;
    }
    const entry = pushUndo();
    if (edit.active) edit.entry = entry;
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isTextEntryTarget(e.target as HTMLInputElement | null)) return;
      // Shift or Caps Lock report an uppercase key; non-Latin layouts use the physical key.
      const key = shortcutKey(e);
      if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && key === 'z' && e.shiftKey) {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [undo, redo]);

  /* mutations */
  // Text mutations — undo captured via onTextFocus / onTextBlur
  const setTitle = (title: string) => setState(s => ({ ...s, title }));
  const renamePerson = (id: ID, name: string) =>
    setState(s => ({ ...s, people: s.people.map(p => (p.id === id ? { ...p, name } : p)) }));
  // A pasted list of names: the first renames this person, the rest are added after them.
  // Recorded into the focused name's undo step, so one undo reverts the whole paste.
  const pastePeople = (id: ID, name: string, more: string[]) => {
    if (!textEntryRef.current) pushUndo();
    if (more.length > 0 && stateRef.current.people.some(p => p.id === id)) {
      // Focus stays in the name field, so announce the added people in the person status region.
      const message = pastedPeopleMessage(more.length, personLabel({ name }));
      setPersonStatus(prev => repeatSafeStatus(prev, message));
    }
    const added = more.map(n => ({ id: uid(), name: n }));
    setState(s => {
      const idx = s.people.findIndex(p => p.id === id);
      if (idx === -1) return s;
      const people = [...s.people];
      people.splice(idx, 1, { ...people[idx], name }, ...added);
      return { ...s, people };
    });
  };
  const updateProject = (id: ID, patch: Partial<Project>) => {
    if (changesDiscreteField(stateRef.current.projects.find(p => p.id === id), patch, PROJECT_TEXT_FIELDS)) {
      pushUndo();
    }
    setState(s => ({
      ...s,
      projects: s.projects.map(p => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };
  const updateMilestone = (projectId: ID, milestoneId: ID, patch: Partial<Omit<Milestone, 'id'>>) => {
    const current = milestoneOf(stateRef.current.projects.find(p => p.id === projectId), milestoneId);
    if (!current) return;
    if (changesDiscreteField(current, patch, MILESTONE_TEXT_FIELDS)) pushUndo();
    setState(s => ({
      ...s,
      projects: s.projects.map(p => (p.id === projectId
        ? { ...p, milestones: p.milestones?.map(m => (m.id === milestoneId ? { ...m, ...patch } : m)) }
        : p)),
    }));
  };
  const setWeekNote = (weekId: string, text: string) =>
    setState(s => {
      const next = { ...(s.weekNotes ?? {}) };
      const trimmed = text.trim();
      if (trimmed === '') delete next[weekId];
      else next[weekId] = text;
      return { ...s, weekNotes: next };
    });

  // Discrete mutations — push undo before each
  const focusPersonRef = useRef<ID | null>(null);
  const addPerson = (name = 'New person') => {
    pushUndo();
    const id = uid();
    focusPersonRef.current = id;
    setState(s => ({ ...s, people: [...s.people, { id, name }] }));
  };
  // Move focus to a just-added person's name, selected so typing replaces it.
  useEffect(() => {
    const id = focusPersonRef.current;
    if (!id) return;
    focusPersonRef.current = null;
    const input = document.querySelector<HTMLInputElement>(`input[data-person-id="${CSS.escape(id)}"]`);
    input?.focus();
    input?.select();
  }, [state.people]);
  const [personStatus, setPersonStatus] = useState('');
  const movePerson = (id: ID, dir: -1 | 1) => {
    const people = stateRef.current.people;
    const from = people.findIndex(p => p.id === id);
    if (from !== -1 && from + dir >= 0 && from + dir < people.length) {
      const message = movedMessage(personLabel(people[from]), from + dir, people.length);
      setPersonStatus(prev => repeatSafeStatus(prev, message));
    }
    if (withPersonMoved(stateRef.current, id, dir) === stateRef.current) return;
    pushUndo();
    setState(s => withPersonMoved(s, id, dir));
  };
  const removePerson = (id: ID) => {
    const person = stateRef.current.people.find(p => p.id === id);
    if (!person) return;
    pushUndo();
    showUndoToast(`Removed ${personLabel(person)}`);
    setState(s => ({
      ...s,
      people: s.people.filter(p => p.id !== id),
      assignments: s.assignments.filter(a => a.personId !== id),
      projects: s.projects.map(p => (p.driId === id ? { ...p, driId: null } : p)),
    }));
  };
  const addProject = (): ID => {
    pushUndo();
    const id = uid();
    setState(s => ({
      ...s,
      projects: addProjectToList(s.projects, {
        id, name: 'New project', color: nextProjectColor(s.projects), driId: null,
      }),
    }));
    return id;
  };
  const removeProject = (id: ID) => {
    const project = stateRef.current.projects.find(p => p.id === id);
    if (!project) return;
    pushUndo();
    showUndoToast(`Deleted ${toastName(project.name, 'Untitled project')}`);
    setState(s => ({
      ...s,
      projects: s.projects.filter(p => p.id !== id),
      assignments: s.assignments.filter(a => a.projectId !== id),
    }));
  };
  const addMilestones = (projectId: ID, items: Omit<Milestone, 'id'>[]) => {
    if (items.length === 0) return;
    pushUndo();
    setState(s => ({
      ...s,
      projects: s.projects.map(p => (p.id === projectId
        ? { ...p, milestones: [...(p.milestones ?? []), ...items.map(item => ({ ...item, id: uid() }))] }
        : p)),
    }));
  };
  // Runs whenever scope tracking loads the project's epic. No undo entry: it mirrors GitHub,
  // so it bypasses undo recording and undo keeps it like a collaborator's edit.
  const syncMilestones = useCallback((projectId: ID, found: { name: string; url: string }[]) => {
    const ids = new Map<string, ID>();
    const makeId = (url: string) => {
      let id = ids.get(url);
      if (!id) ids.set(url, (id = uid()));
      return id;
    };
    const apply = (s: State): State => {
      const project = s.projects.find(p => p.id === projectId);
      if (!project) return s;
      const milestones = syncGitHubMilestones(project.milestones, found, makeId);
      if (milestones === project.milestones) return s;
      return { ...s, projects: s.projects.map(p => (p.id === projectId ? { ...p, milestones } : p)) };
    };
    setPlanState(apply);
  }, [setPlanState]);
  const removeMilestone = (projectId: ID, milestoneId: ID) => {
    const milestone = milestoneOf(stateRef.current.projects.find(p => p.id === projectId), milestoneId);
    if (!milestone) return;
    pushUndo();
    showUndoToast(removedMilestoneMessage(milestone.name));
    setState(s => removeMilestoneFromState(s, projectId, milestoneId));
  };
  const setAssignmentMilestone = (assignmentId: ID, milestoneId: ID | undefined) => {
    if (setAssignmentMilestoneInState(stateRef.current, assignmentId, milestoneId) === stateRef.current) return;
    pushUndo();
    setState(s => setAssignmentMilestoneInState(s, assignmentId, milestoneId));
  };
  const descopeProject = (id: ID) => {
    const proj = stateRef.current.projects.find(p => p.id === id);
    if (!proj || proj.descoped) return;
    pushUndo();
    showUndoToast(`Descoped ${toastName(proj.name, 'Untitled project')}`);
    setState(s => ({
      ...s,
      projects: s.projects.map(p => (p.id === id ? { ...p, descoped: true } : p)),
    }));
  };
  const restoreProject = (id: ID) => {
    const proj = stateRef.current.projects.find(p => p.id === id);
    if (!proj?.descoped) return;
    pushUndo();
    showUndoToast(`Restored ${toastName(proj.name, 'Untitled project')}`);
    setState(s => ({ ...s, projects: restoreProjectInList(s.projects, id) }));
  };
  const moveProjectToIndex = (id: ID, targetIndex: number) => {
    if (withProjectMovedToIndex(stateRef.current, id, targetIndex) === stateRef.current) return;
    pushUndo();
    setState(s => withProjectMovedToIndex(s, id, targetIndex));
  };
  // Text edits; undo is captured via onTextFocus / onTextBlur
  const editQuarterText = (patch: Partial<NonNullable<State['quarter']>>) =>
    setState(s => {
      const current = ensureQuarter(s);
      return { ...s, quarter: { ...current, ...patch } };
    });
  const editBufferText = (bufferId: ID, patch: Partial<{ label: string; note?: string }>) =>
    setState(s => {
      const current = ensureQuarter(s);
      return {
        ...s,
        quarter: {
          ...current,
          buffers: current.buffers.map(b => (b.id === bufferId ? { ...b, ...patch } : b)),
        },
      };
    });
  const updateQuarter = (patch: Partial<NonNullable<State['quarter']>>) => {
    numberEditCheckpoint();
    setState(s => {
      const current = ensureQuarter(s);
      return { ...s, quarter: { ...current, ...patch } };
    });
  };
  const addBuffer = () => {
    pushUndo();
    setState(s => {
      const current = ensureQuarter(s);
      return {
        ...s,
        quarter: {
          ...current,
          buffers: [...current.buffers, { id: uid(), label: 'Buffer', pct: 5 }],
        },
      };
    });
  };
  const updateBuffer = (bufferId: ID, patch: Partial<{ label: string; pct: number; note?: string }>) => {
    numberEditCheckpoint();
    setState(s => {
      const current = ensureQuarter(s);
      return {
        ...s,
        quarter: {
          ...current,
          buffers: current.buffers.map(b => (b.id === bufferId ? { ...b, ...patch } : b)),
        },
      };
    });
  };
  const removeBuffer = (bufferId: ID) => {
    const buffer = ensureQuarter(stateRef.current).buffers.find(b => b.id === bufferId);
    if (!buffer) return;
    pushUndo();
    showUndoToast(removedBufferMessage(buffer.label));
    setState(s => {
      const current = ensureQuarter(s);
      return {
        ...s,
        quarter: { ...current, buffers: current.buffers.filter(b => b.id !== bufferId) },
      };
    });
  };
  const installDefaultBuffers = () => {
    pushUndo();
    setState(s => {
      const current = ensureQuarter(s);
      return {
        ...s,
        quarter: { ...current, buffers: DEFAULT_BUFFERS.map(b => ({ ...b, id: uid() })) },
      };
    });
  };
  const saveDefaultQuarter = () => {
    if (stateRef.current.quarter) return;
    pushUndo();
    setState(s => (s.quarter ? s : { ...s, quarter: { ...DEFAULT_QUARTER, buffers: [] } }));
  };
  // The start of an iteration added after the last one, or null when it would
  // fall after 9999-12-31 (such an iteration would be dropped on save).
  const nextIterationStart = (iterations: readonly { startDate: string }[]) =>
    iterations.length === 0
      ? toISODate(mondayOf(new Date()))
      : shiftedDay(iterations[iterations.length - 1].startDate, 14);
  const addIteration = () => {
    if (nextIterationStart(stateRef.current.iterations) == null) return;
    pushUndo();
    setState(s => {
      const startDate = nextIterationStart(s.iterations);
      if (startDate == null) return s;
      const next = [...s.iterations, { id: uid(), startDate }];
      next.sort((a, b) => a.startDate.localeCompare(b.startDate));
      return { ...s, iterations: next };
    });
  };
  const pastIterationStart = (iterations: readonly { startDate: string }[]) =>
    iterations.length === 0 ? toISODate(mondayOf(new Date())) : shiftedDay(iterations[0].startDate, -14);
  const addPastIteration = () => {
    const start = pastIterationStart(stateRef.current.iterations);
    if (start == null) return;
    pushUndo();
    showUndoToast(addedPastIterationMessage(start));
    setState(s => {
      const startDate = pastIterationStart(s.iterations);
      if (startDate == null) return s;
      const next = [{ id: uid(), startDate }, ...s.iterations];
      next.sort((a, b) => a.startDate.localeCompare(b.startDate));
      return { ...s, iterations: next };
    });
  };
  const setIterationStart = (id: ID, isoDate: string) => {
    const current = stateRef.current.iterations;
    if (withIterationStart(current, id, isoDate) === current) return;
    pushUndo();
    setState(s => {
      const iterations = withIterationStart(s.iterations, id, isoDate);
      return iterations === s.iterations ? s : { ...s, iterations };
    });
  };
  const removeIteration = (iterationId: ID) => {
    if (!stateRef.current.iterations.some(i => i.id === iterationId)) return;
    pushUndo();
    showUndoToast(removedIterationMessage(stateRef.current.iterations, iterationId));
    setState(s => {
      const weekIds = new Set([`${iterationId}:0`, `${iterationId}:1`]);
      let weekNotes = s.weekNotes;
      if (weekNotes && [...weekIds].some(w => w in weekNotes!)) {
        weekNotes = { ...weekNotes };
        for (const w of weekIds) delete weekNotes[w];
      }
      return {
        ...s,
        iterations: s.iterations.filter(i => i.id !== iterationId),
        assignments: s.assignments.filter(a => !weekIds.has(a.weekId)),
        weekNotes,
      };
    });
  };
  const setIterationGoal = (iterationId: ID, goal: string) => {
    pushUndo();
    setState(s => ({
      ...s,
      iterations: s.iterations.map(i =>
        i.id === iterationId
          ? { ...i, goal: goal.trim() ? goal.trim() : undefined }
          : i,
      ),
    }));
  };
  const duplicateIteration = (sourceId: ID) => {
    if (!stateRef.current.iterations.some(i => i.id === sourceId)) return;
    if (nextIterationStart(stateRef.current.iterations) == null) return;
    pushUndo();
    showUndoToast(duplicatedIterationMessage(stateRef.current.iterations, sourceId));
    setState(s => {
      const src = s.iterations.find(i => i.id === sourceId);
      const startDate = nextIterationStart(s.iterations);
      if (!src || startDate == null) return s;
      const newId = uid();
      const newIter: Iteration = {
        id: newId,
        startDate,
        goal: src.goal,
      };
      const srcW0 = `${sourceId}:0`;
      const srcW1 = `${sourceId}:1`;
      const copiedAssignments = s.assignments
        .filter(a => a.weekId === srcW0 || a.weekId === srcW1)
        .map(a => ({
          ...a,
          id: uid(),
          weekId: a.weekId === srcW0 ? `${newId}:0` : `${newId}:1`,
        }));
      const nextWeekNotes = { ...(s.weekNotes ?? {}) };
      const srcNote0 = s.weekNotes?.[srcW0];
      const srcNote1 = s.weekNotes?.[srcW1];
      if (srcNote0) nextWeekNotes[`${newId}:0`] = srcNote0;
      if (srcNote1) nextWeekNotes[`${newId}:1`] = srcNote1;
      return {
        ...s,
        iterations: [...s.iterations, newIter],
        assignments: [...s.assignments, ...copiedAssignments],
        weekNotes: nextWeekNotes,
      };
    });
  };
  const addAssignment = (personId: ID, weekId: string, projectId: ID, milestoneId?: ID) => {
    const slot = { personId, weekId, projectId, milestoneId };
    const id = uid();
    if (withAssignmentAdded(stateRef.current, slot, id) === stateRef.current) return;
    pushUndo();
    setState(s => withAssignmentAdded(s, slot, id));
  };
  /** Adds one project (and milestone) to several weeks as a single undo step. */
  const addAssignments = (personId: ID, weekIds: string[], projectId: ID, milestoneId?: ID) => {
    const slots = weekIds.map(weekId => ({ slot: { personId, weekId, projectId, milestoneId }, id: uid() }));
    const addAll = (s: PlanState) => slots.reduce((acc, { slot, id }) => withAssignmentAdded(acc, slot, id), s);
    if (addAll(stateRef.current) === stateRef.current) return;
    pushUndo();
    setState(addAll);
  };
  const moveAssignment = (assignmentId: ID, personId: ID, weekId: string) => {
    if (withAssignmentMoved(stateRef.current, assignmentId, personId, weekId) === stateRef.current) return;
    pushUndo();
    setState(s => withAssignmentMoved(s, assignmentId, personId, weekId));
  };
  const removeAssignment = (id: ID) => {
    if (!stateRef.current.assignments.some(a => a.id === id)) return;
    pushUndo();
    setState(s => ({ ...s, assignments: s.assignments.filter(a => a.id !== id) }));
  };
  const clearAssignments = () => {
    if (stateRef.current.assignments.length === 0) return;
    pushUndo();
    showUndoToast('Cleared chart');
    setState(s => ({ ...s, assignments: [] }));
  };

  /* Auto-scroll the chart so the current iteration is the first one visible.
   * Runs when the current iteration changes (e.g. after the plan loads from
   * the server, or after editing iteration dates). Past iterations remain
   * accessible by scrolling left. */
  const chartScrollRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledIterRef = useRef<ID | null>(null);
  const [collapsedIterationIds, setCollapsedIterationIds] = useState<Set<ID>>(
    () => readCollapsedIterationIds(slug),
  );
  const didAutoCollapse = useRef(false);
  // Set while an auto-collapse is about to change the layout, so the initial scroll waits for it.
  const autoCollapsePending = useRef(false);

  // On first load, auto-collapse past iterations if no stored preference exists
  useEffect(() => {
    if (didAutoCollapse.current) return;
    if (state.iterations.length === 0) return;
    if (hasStoredCollapsedIds(slug)) { didAutoCollapse.current = true; return; }
    didAutoCollapse.current = true;
    const today = startOfToday();
    const pastIds = state.iterations
      .filter(iter => iterationTone(iter, today) === 'past')
      .map(iter => iter.id);
    if (pastIds.length > 0) {
      autoCollapsePending.current = true;
      setCollapsedIterationIds(prev => {
        const next = new Set(prev);
        for (const id of pastIds) next.add(id);
        return next;
      });
    }
  }, [slug, state.iterations]);

  // Keyed on the iteration ids, not the array: every remote update brings a new
  // `state.iterations` array, and the save below rewrites localStorage.
  const iterationIdsKey = JSON.stringify(state.iterations.map(iter => iter.id));
  const validIterationIds = useMemo(
    () => new Set<ID>(JSON.parse(iterationIdsKey) as ID[]),
    [iterationIdsKey],
  );

  useEffect(() => {
    setCollapsedIterationIds(prev => {
      let changed = false;
      const next = new Set<ID>();
      for (const id of prev) {
        if (validIterationIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [validIterationIds]);

  useEffect(() => {
    const ids = [...collapsedIterationIds].filter(id => validIterationIds.has(id));
    writeCollapsedIterationIds(slug, ids);
  }, [slug, collapsedIterationIds, validIterationIds]);

  // A user's toggle keeps the chart where it is; only loading, a new current iteration or a layout swap snaps it.
  const toggleIterationCollapsed = (id: ID) => {
    setCollapsedIterationIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /* projects panel state */
  const [transposed, setTransposed] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(TRANSPOSED_KEY);
      return stored === null ? false : stored === '1';
    } catch {
      return false;
    }
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => readDarkMode());
  useEffect(() => {
    applyDarkMode(document.documentElement, darkMode);
    try { localStorage.setItem(DARK_MODE_KEY, darkMode ? '1' : '0'); } catch {}
  }, [darkMode]);
  const [editingProjectId, setEditingProjectId] = useState<ID | null>(
    () => (initialProjectId && state.projects.some(p => p.id === initialProjectId) ? initialProjectId : null),
  );
  // Keep the address bar pointing at the open project so the link can be shared.
  useEffect(() => {
    const target = editingProjectId ? `/${slug}/p/${editingProjectId}` : `/${slug}`;
    if (window.location.pathname !== target) window.history.replaceState(null, '', target);
  }, [slug, editingProjectId]);
  const [isAddingProject, setIsAddingProject] = useState(false);
  // The chart spotlight: the project hovered in the Projects panel or capacity bars, else the
  // project whose row holds keyboard focus (only while it is still an active project).
  const [hoveredProjectId, setHoveredProjectId] = useState<ID | null>(null);
  const [focusedProjectId, setFocusedProjectId] = useState<ID | null>(null);
  const [passwordDialog, setPasswordDialog] = useState<PasswordDialogMode | null>(null);
  const [quarterModalOpen, setQuarterModalOpen] = useState(false);
  // Default to "show what fits" when the quarter is configured — if the user has
  // set up capacity, they probably want to see the over/under-capacity cut line.
  const [showWhatFits, setShowWhatFits] = useState<boolean>(() => !!state.quarter);
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedMdStatus, setCopiedMdStatus] = useState('');
  const [markdownToCopy, setMarkdownToCopy] = useState<string | null>(null);
  const closeCopyMarkdown = useCallback(() => setMarkdownToCopy(null), []);
  const copiedMdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copiedMdTimer.current) clearTimeout(copiedMdTimer.current);
  }, []);
  const [passwordSaved, setPasswordSaved] = useState<string | null>(null);
  const [passwordSavedStatus, setPasswordSavedStatus] = useState('');
  const passwordSavedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (passwordSavedTimer.current) clearTimeout(passwordSavedTimer.current);
  }, []);
  const onPasswordSaved = useCallback((mode: PasswordDialogMode) => {
    const message = passwordSavedMessage(mode);
    setPasswordSaved(message);
    setPasswordSavedStatus(prev => repeatSafeStatus(prev, message));
    if (passwordSavedTimer.current) clearTimeout(passwordSavedTimer.current);
    passwordSavedTimer.current = setTimeout(() => {
      passwordSavedTimer.current = null;
      setPasswordSaved(null);
      setPasswordSavedStatus(prev => clearedStatus(prev, message));
    }, 2000);
  }, []);
  // Change URL remounts the plan at its new slug; the view mounted there confirms the rename.
  const [renamedTo] = useState(() => hasPendingRename(slug) ? slug : null);
  const [renamedShown, setRenamedShown] = useState(false);
  const [renamedStatus, setRenamedStatus] = useState('');
  useEffect(() => {
    if (!renamedTo) return;
    clearPendingRename();
    const message = renamedUrlMessage(renamedTo);
    setRenamedShown(true);
    setRenamedStatus(prev => repeatSafeStatus(prev, message));
    const timer = setTimeout(() => {
      setRenamedShown(false);
      setRenamedStatus(prev => clearedStatus(prev, message));
    }, 4000);
    return () => clearTimeout(timer);
  }, [renamedTo]);

  // The field the editor opens focused on, when a projects table cell opened it.
  const [editingField, setEditingField] = useState<ProjectEditField | undefined>(undefined);
  useEffect(() => {
    if (!editingProjectId) setEditingField(undefined);
  }, [editingProjectId]);
  const editProject = (id: ID, field?: ProjectEditField) => {
    setIsAddingProject(false);
    setEditingField(field);
    setEditingProjectId(id);
  };

  const activeInitiatives = useMemo(
    () => activeProjects(state.projects),
    [state.projects],
  );
  const descopedInitiatives = useMemo(
    () => state.projects.filter(p => p.descoped),
    [state.projects],
  );
  // A removed row may not fire blur (e.g. another viewer descoped it), so forget a focused id once its
  // project stops being active; it then can't come back if the project is restored.
  useEffect(() => {
    if (focusedProjectId != null && !activeInitiatives.some(p => p.id === focusedProjectId)) setFocusedProjectId(null);
  }, [focusedProjectId, activeInitiatives]);
  const highlightedProjectId =
    hoveredProjectId ??
    (focusedProjectId != null && activeInitiatives.some(p => p.id === focusedProjectId) ? focusedProjectId : null);
  const projectListRef = useRef<HTMLDivElement>(null);
  const addProjectRef = useRef<HTMLButtonElement>(null);
  /** A project row just descoped or deleted, so focus can move to the same button on the row that took its place. */
  const removedProjectRow = useRef<{ index: number; selector: string } | null>(null);
  const markProjectRowRemoved = (id: ID, selector: string) => {
    // A descoped project (opened from its link) has no row; -1 sends focus to Add project.
    removedProjectRow.current = { index: activeInitiatives.findIndex(p => p.id === id), selector };
  };
  useEffect(() => {
    const removed = removedProjectRow.current;
    if (!removed) return;
    removedProjectRow.current = null;
    focusAfterRemoval(projectListRef.current, removed.selector, removed.index, addProjectRef.current);
  }, [activeInitiatives]);
  const unrankedCount = activeInitiatives.filter(p => p.priority == null).length;
  /** A descoped project just restored or deleted from the Descoped drawer, so focus can move to what took its place. */
  const descopedRemoval = useRef<{ index: number; action: 'restore' | 'delete'; id: ID } | null>(null);
  useEffect(() => {
    const removal = descopedRemoval.current;
    if (!removal) return;
    descopedRemoval.current = null;
    const fallback = removal.action === 'restore'
      ? document.querySelector<HTMLElement>(`[data-descope-project="${CSS.escape(removal.id)}"]`)
      : addProjectRef.current;
    focusAfterRemoval(
      document.querySelector('[data-descoped-drawer]'),
      removal.action === 'restore' ? 'button[data-restore-descoped]' : 'button[data-delete-descoped]',
      removal.index,
      fallback,
    );
  }, [descopedInitiatives.length]);
  const removeDescoped = (action: 'restore' | 'delete', id: ID) => {
    descopedRemoval.current = { index: descopedInitiatives.findIndex(p => p.id === id), action, id };
    if (action === 'restore') restoreProject(id);
    else removeProject(id);
  };
  const fitMarkerIndex = useMemo(
    () => fitCutoffIndex(activeInitiatives, p => p.estimateEM ?? 0, cap.capacityEM, cap.hasConfiguredQuarter),
    [activeInitiatives, cap.capacityEM, cap.hasConfiguredQuarter],
  );

  const copyMarkdown = useCallback(async () => {
    const md = exportPlanMarkdown(state, cap, activeInitiatives, descopedInitiatives);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      setCopiedMdStatus(prev => repeatSafeStatus(prev, COPIED_MESSAGE));
      if (copiedMdTimer.current) clearTimeout(copiedMdTimer.current);
      copiedMdTimer.current = setTimeout(() => {
        copiedMdTimer.current = null;
        setCopiedMd(false);
        setCopiedMdStatus(prev => clearedStatus(prev, COPIED_MESSAGE));
      }, 1800);
    } catch {
      // The clipboard is missing or denied: show the Markdown, selected, to copy by hand.
      setMarkdownToCopy(md);
    }
  }, [state, cap, activeInitiatives, descopedInitiatives]);
  const downloadReleaseIcs = useCallback(() => {
    const ics = exportReleasesIcs({
      title: state.title,
      slug,
      planUrl: `${window.location.origin}/${slug}`,
      projects: state.projects,
      people: state.people,
    });
    if (ics === null) {
      window.alert(noReleasesMessage(state.projects));
      return;
    }
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-releases.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }, [state.title, state.projects, state.people, slug]);
  const downloadAllocationCsv = useCallback(() => {
    const csv = exportAllocationCsv(state);
    if (csv === null) {
      window.alert(noAllocationMessage(state));
      return;
    }
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-allocation.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }, [state, slug]);
  // The ref guards a second run before React re-renders; the state drives the menu items and status.
  // Start next quarter and Duplicate plan share it, so only one new plan is created at a time.
  const creatingPlanRef = useRef(false);
  const [creatingPlan, setCreatingPlan] = useState<'next' | 'copy' | null>(null);
  const createPlanFrom = useCallback(async (kind: 'next' | 'copy', name: string, newState: PlanState, fallback: string) => {
    if (creatingPlanRef.current) return;
    creatingPlanRef.current = true;
    setCreatingPlan(kind);
    try {
      const r = await fetch('/api/plans', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, state: newState }),
      });
      if (!r.ok) {
        throw new CreatePlanError(createPlanErrorMessage(r.status, await r.text().catch(() => ''), fallback));
      }
      const { slug: newSlug } = await r.json();
      navigate('/' + newSlug);
    } catch (e) {
      creatingPlanRef.current = false;
      setCreatingPlan(null);
      // Network failures and unreadable success bodies get the generic line.
      window.alert(e instanceof CreatePlanError && e.message ? e.message : fallback);
    }
  }, []);
  const startNextQuarter = useCallback(async () => {
    if (creatingPlanRef.current) return;
    const name = nextQuarterName(state.title);
    const nextState = nextQuarterState(state, name, uid);
    if (!nextState) {
      window.alert(NEXT_QUARTER_TOO_LATE_MESSAGE);
      return;
    }
    const ok = window.confirm(
      `Create "${name}" with this plan's people, projects and quarter setup?\n\n` +
      'The chart and week notes start empty. ' +
      (hasPassword ? 'The password is not copied, so anyone with the new plan\'s link can open it. ' : '') +
      'This plan stays unchanged.',
    );
    if (!ok) return;
    await createPlanFrom('next', name, nextState, NEXT_QUARTER_FALLBACK);
  }, [state, hasPassword, createPlanFrom]);
  const duplicatePlan = useCallback(async () => {
    if (creatingPlanRef.current) return;
    const name = duplicatePlanName(state.title);
    const copy = duplicatePlanState(state, name);
    const ok = window.confirm(
      `Create "${name}", a copy of this plan with the same chart, week notes, projects and quarter setup?\n\n` +
      (hasPassword ? 'The password is not copied, so anyone with the copy\'s link can open it. ' : '') +
      'Edits to the copy don\'t change this plan.',
    );
    if (!ok) return;
    await createPlanFrom('copy', name, copy, DUPLICATE_PLAN_FALLBACK);
  }, [state, hasPassword, createPlanFrom]);
  const [deletingPlan, setDeletingPlan] = useState(false);
  const deletingPlanRef = useRef(false);
  // A reply arriving after this view unmounted belongs to a page the user already left, even when a
  // plan opened since sits at the same slug.
  const planViewMountedRef = useRef(true);
  useEffect(() => {
    planViewMountedRef.current = true;
    return () => { planViewMountedRef.current = false; };
  }, []);
  // Deleting and changing the URL wait for each other: a rename landing first would
  // leave the DELETE aimed at the old, now-missing slug.
  const [renamingPlan, setRenamingPlan] = useState(false);
  const renamingPlanRef = useRef(false);
  const deleteThisPlan = useCallback(async () => {
    if (deletingPlanRef.current || renamingPlanRef.current) return;
    const input = window.prompt(deletePlanPrompt(slug), '');
    if (input === null) return;
    if (!confirmsDelete(input, slug)) {
      window.alert(deleteMismatchMessage(slug));
      return;
    }
    deletingPlanRef.current = true;
    setDeletingPlan(true);
    const result = await deletePlan();
    // The user may have left for Home or another plan while the request ran.
    if (!planViewMountedRef.current || !isPlanPath(window.location.pathname, slug)) return;
    if (result.ok && result.replaced) {
      // Another plan took this slug while the request ran, and this view now shows it: stay on it.
      deletingPlanRef.current = false;
      setDeletingPlan(false);
      return;
    }
    if (result.ok) {
      // Replace the deleted plan's history entry, so Back doesn't land on Plan not found.
      navigate('/', { replace: true });
      return;
    }
    deletingPlanRef.current = false;
    setDeletingPlan(false);
    window.alert(deletePlanErrorMessage(result.error));
  }, [slug, deletePlan]);
  const changeUrl = useCallback(async () => {
    if (deletingPlanRef.current || renamingPlanRef.current) return;
    // After a rejected slug the prompt reopens with what was typed, so it can be fixed.
    let suggested = slug;
    for (;;) {
      const input = window.prompt(
        `Change this plan's URL slug. ${SLUG_RULE_MESSAGE}`,
        suggested,
      );
      if (input === null) return;
      suggested = input.trim().toLowerCase();
      if (suggested === slug) return;
      const newSlug = parseSlugInput(input);
      if (newSlug === null) {
        window.alert(SLUG_RULE_MESSAGE);
        continue;
      }
      const reserved = reservedSlugMessage(newSlug);
      if (reserved) {
        window.alert(reserved);
        continue;
      }
      renamingPlanRef.current = true;
      setRenamingPlan(true);
      const result = await renameSlug(newSlug).finally(() => {
        renamingPlanRef.current = false;
        setRenamingPlan(false);
      });
      if (!result.ok) {
        // The plan is gone from this URL; the Plan not found screen explains it.
        if (result.error === 'missing') return;
        if (result.error === 'slug_exists' || result.error === 'invalid_slug') {
          window.alert(result.error === 'slug_exists' ? 'That URL is already in use.'
            : SLUG_RULE_MESSAGE);
          continue;
        }
        window.alert(
          result.error === 'auth_required' ? 'Unlock this plan before changing its URL.'
            : 'Could not change the plan URL. Try again.',
        );
        return;
      }
      notePendingRename(newSlug);
      replaceSlug(newSlug);
      return;
    }
  }, [renameSlug, slug]);
  useEffect(() => {
    try { localStorage.setItem(TRANSPOSED_KEY, transposed ? '1' : '0'); } catch {}
    // re-trigger auto-scroll on layout swap
    lastScrolledIterRef.current = null;
  }, [transposed]);
  useRunLabelReveal(chartScrollRef, transposed);

  // Snaps an iteration's start flush against the sticky header/column; false if it isn't drawn yet.
  const scrollToIteration = useCallback((iterationId: ID): boolean => {
    const scroller = chartScrollRef.current;
    if (!scroller) return false;
    const target = scroller.querySelector<HTMLElement>(
      `[data-iter-id="${CSS.escape(iterationId)}"]`,
    );
    if (!target) return false;
    const t = target.getBoundingClientRect();
    if (transposed) {
      // Measure a sticky header cell: the thead itself scrolls away, so its bottom moves with scrollTop.
      const header = scroller.querySelector('thead th')?.getBoundingClientRect();
      if (!header) return false;
      // The no-people hint sticks below the header, so start the iteration below it too.
      const hint = scroller.querySelector('[data-sticky-hint]')?.getBoundingClientRect();
      const top = hint ? header.bottom + hint.height : header.bottom;
      scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + t.top - top) });
    } else {
      const corner = scroller.querySelector('thead th')?.getBoundingClientRect();
      if (!corner) return false;
      scroller.scrollTo({ left: Math.max(0, scroller.scrollLeft + t.left - corner.right) });
    }
    return true;
  }, [transposed]);

  useEffect(() => {
    if (!currentIterationId) return;
    if (lastScrolledIterRef.current === currentIterationId) return;
    if (autoCollapsePending.current) {
      autoCollapsePending.current = false;
      return;
    }
    if (scrollToIteration(currentIterationId)) lastScrolledIterRef.current = currentIterationId;
  }, [collapsedIterationIds, currentIterationId, scrollToIteration]);

  const scrollToToday = useCallback(() => {
    if (currentIterationId) scrollToIteration(currentIterationId);
  }, [currentIterationId, scrollToIteration]);

  const [panel, setPanel] = useState<PanelPrefs>(() => {
    try {
      return parsePanelPrefs(localStorage.getItem(PANEL_KEY));
    } catch {
      return DEFAULT_PANEL;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(PANEL_KEY, JSON.stringify(panel));
    } catch {}
  }, [panel]);
  const [viewportHeight, setViewportHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // The saved height is kept as-is so a taller window restores it; render, announce and step from this.
  const panelHeight = clampPanelHeight(panel.height, viewportHeight);
  const panelMax = panelMaxHeight(viewportHeight);

  // Pointer events cover mouse, touch and pen; capture keeps the drag on the grabber.
  const onResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panel.collapsed || !e.isPrimary) return;
    e.preventDefault();
    const grabber = e.currentTarget;
    const pointerId = e.pointerId;
    const startY = e.clientY;
    const startH = panelHeight;
    try {
      grabber.setPointerCapture(pointerId);
    } catch {}
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dy = startY - ev.clientY;
      const next = clampPanelHeight(startH + dy, window.innerHeight);
      setPanel(p => ({ ...p, height: next }));
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const onResizeKey = (e: React.KeyboardEvent) => {
    let next: number;
    if (e.key === 'ArrowUp') next = panelHeight + PANEL_KEY_STEP;
    else if (e.key === 'ArrowDown') next = panelHeight - PANEL_KEY_STEP;
    else if (e.key === 'Home') next = PANEL_MIN_HEIGHT;
    else if (e.key === 'End') next = panelMax;
    else return;
    e.preventDefault();
    const height = clampPanelHeight(next, viewportHeight);
    setPanel(p => ({ ...p, height }));
  };

  const editingProject = useMemo(
    () => state.projects.find(p => p.id === editingProjectId) ?? null,
    [state.projects, editingProjectId],
  );
  // Close the editor once its project is gone (e.g. a collaborator deleted it or undid its
  // creation), so the URL drops /p/<id> and the editor doesn't reopen if the project returns.
  useEffect(() => {
    if (editingProjectId && !editingProject) {
      setEditingProjectId(null);
      setIsAddingProject(false);
    }
  }, [editingProjectId, editingProject]);
  const assignedByMilestone = useMemo(
    () => milestoneWeeks(state.assignments, editingProjectId),
    [state.assignments, editingProjectId],
  );

  return (
    <>
    <div className="flex h-screen w-screen flex-col">
      {/* Toolbar */}
      <header className="relative z-40 flex items-center gap-2 border-b border-ink-200/80 bg-white/70 px-4 py-2.5 backdrop-blur-md">
        <h1 className="sr-only">{planLabel(state.title)}</h1>
        <a
          href="/"
          onClick={(e) => {
            if (!isPlainLeftClick(e)) return;
            e.preventDefault();
            navigate('/');
          }}
          className="mr-1 inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
          title="Back to all plans"
        >
          ← Plans
        </a>
        <input
          className="min-w-0 flex-1 text-ellipsis rounded-md border border-transparent bg-transparent px-2.5 py-1.5 text-[14px] font-semibold text-ink-900 outline-none transition hover:bg-ink-100/70 focus:border-ink-300 focus:bg-white focus:ring-2 focus:ring-brand-200"
          aria-label="Plan name"
          placeholder="Plan name"
          title={planLabel(state.title)}
          value={state.title}
          maxLength={MAX_PLAN_NAME_LENGTH}
          onChange={e => setTitle(e.target.value)}
          onFocus={onTextFocus}
          onBlur={onTitleBlur}
        />
        <span role="status" className="sr-only">{copiedMdStatus}</span>
        <span role="status" className="sr-only" data-testid="renamed-status">{renamedStatus}</span>
        <span role="status" className="sr-only" data-testid="password-saved-status">{passwordSavedStatus}</span>
        <span role="status" className="sr-only">{personStatus}</span>
        <span role="status" className="sr-only" data-testid="notice-status">{noticeStatus}</span>
        <span role="status" className="sr-only">{creatingPlan === 'next' ? 'Creating next quarter…' : creatingPlan === 'copy' ? 'Duplicating plan…' : ''}</span>
        {copiedMd && (
          <span aria-hidden="true" className="anim-pop-in inline-flex h-6 items-center rounded-full bg-emerald-100 px-2 dark:bg-emerald-50 text-[11px] font-medium text-emerald-700">
            Copied!
          </span>
        )}
        {renamedShown && renamedTo && (
          <span aria-hidden="true" data-testid="renamed-url" className="anim-pop-in inline-flex h-6 items-center rounded-full bg-emerald-100 px-2 dark:bg-emerald-50 text-[11px] font-medium text-emerald-700">
            {renamedUrlMessage(renamedTo)}
          </span>
        )}
        {passwordSaved && (
          <span aria-hidden="true" data-testid="password-saved" className="anim-pop-in inline-flex h-6 items-center rounded-full bg-emerald-100 px-2 dark:bg-emerald-50 text-[11px] font-medium text-emerald-700">
            {passwordSaved}
          </span>
        )}
        {hasPassword && (
          <button
            type="button"
            onClick={() => setPasswordDialog('change')}
            title="Password-protected — click to change or remove"
            className="inline-flex h-6 items-center gap-1 rounded-md bg-amber-100 px-2 text-[11px] font-medium text-amber-800 transition hover:bg-amber-200 dark:hover:bg-amber-50"
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden>
              <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
              <path d="M5 7V5a3 3 0 1 1 6 0v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            Locked
          </button>
        )}
        <Presence conn={conn} peers={peers} offline={offline} />
        <div className="mx-1 h-5 w-px bg-ink-200" aria-hidden />
        <button
          type="button"
          onClick={currentIterationId ? scrollToToday : undefined}
          aria-disabled={currentIterationId ? undefined : true}
          aria-label="Scroll to today's week"
          title={currentIterationId ? "Scroll to today's week" : 'No iteration includes today'}
          data-testid="scroll-to-today"
          className={
            'inline-flex h-7 items-center rounded-md px-2 text-[12px] font-medium transition ' +
            (currentIterationId
              ? 'text-ink-600 hover:bg-ink-100 hover:text-ink-900 active:scale-[0.95]'
              : 'text-ink-300 cursor-not-allowed')
          }
        >
          Today
        </button>
        <IconToolbarButton buttonRef={toolbarUndoRef} disabled={undoLen === 0} onClick={undo} title={UNDO_SHORTCUTS.undoTitle} keyShortcuts={UNDO_SHORTCUTS.undoKeys} label="Undo"><IconUndo /></IconToolbarButton>
        <IconToolbarButton buttonRef={toolbarRedoRef} disabled={redoLen === 0} onClick={redo} title={UNDO_SHORTCUTS.redoTitle} keyShortcuts={UNDO_SHORTCUTS.redoKeys} label="Redo"><IconRedo /></IconToolbarButton>
        <OverflowMenu
          items={[
            { sectionLabel: 'Add' },
            { label: 'Past iteration', icon: <IconArrowLeft />, onClick: addPastIteration, title: 'Add an iteration before the first one' },
            { sectionLabel: 'Plan' },
            {
              label: cap.hasConfiguredQuarter ? 'Quarter setup' : 'Set up quarter',
              icon: cap.hasConfiguredQuarter ? <IconGear /> : <span className="text-amber-500"><IconAlert /></span>,
              onClick: () => setQuarterModalOpen(true),
              title: cap.hasConfiguredQuarter ? 'Edit team size, weeks, buffers' : 'Set up your quarter to enable capacity tracking',
            },
            { label: 'Copy markdown', icon: <IconClipboard />, onClick: copyMarkdown, title: 'Copy a markdown summary of the plan to share with stakeholders' },
            { label: 'Download release calendar (.ics)', icon: <IconCalendar />, onClick: downloadReleaseIcs, title: 'Download project and milestone ship dates as calendar events' },
            { label: 'Download allocation (.csv)', icon: <IconDownload />, onClick: downloadAllocationCsv, title: 'Download who works on what each week as a spreadsheet' },
            creatingPlan === 'next'
              ? { label: 'Creating next quarter…', icon: <IconArrowRight />, onClick: startNextQuarter, disabled: true, title: "Creating the next quarter's plan" }
              : { label: 'Start next quarter', icon: <IconArrowRight />, onClick: startNextQuarter, disabled: creatingPlan != null, title: 'Create a new plan with these people, projects and quarter setup, and an empty chart' },
            creatingPlan === 'copy'
              ? { label: 'Duplicating plan…', icon: <IconDuplicate />, onClick: duplicatePlan, disabled: true, title: 'Creating a copy of this plan' }
              : { label: 'Duplicate plan', icon: <IconDuplicate />, onClick: duplicatePlan, disabled: creatingPlan != null, title: 'Create a separate copy of this plan to try a different allocation' },
            deletingPlan
              ? { label: 'Deleting plan…', icon: <IconTrash />, onClick: deleteThisPlan, disabled: true, title: 'Deleting this plan' }
              : { label: 'Delete plan…', icon: <IconTrash />, onClick: deleteThisPlan, danger: true, disabled: renamingPlan, title: 'Delete this plan for everyone with the link' },
            { sectionLabel: 'View' },
            { label: transposed ? 'People as rows' : 'Weeks as rows', icon: <IconSwap />, onClick: () => setTransposed(t => !t), title: transposed ? 'Switch back to people-as-rows view' : 'Swap rows and columns (weeks as rows)' },
            { label: darkMode ? 'Light mode' : 'Dark mode', icon: darkMode ? <IconSun /> : <IconMoon />, onClick: () => setDarkMode(d => !d), title: darkMode ? 'Switch to light mode' : 'Switch to dark mode' },
            { sectionLabel: 'Sharing' },
            renamingPlan
              ? { label: 'Changing URL…', icon: <IconLink />, onClick: changeUrl, disabled: true, title: "Changing this plan's URL slug" }
              : { label: 'Change URL', icon: <IconLink />, onClick: changeUrl, disabled: deletingPlan, title: "Change this plan's URL slug" },
            hasPassword
              ? { label: 'Change password', icon: <IconLock />, onClick: () => setPasswordDialog('change'), title: 'Change the password required to view this plan' }
              : { label: 'Set password', icon: <IconLock />, onClick: () => setPasswordDialog('set'), title: 'Require a password to view this plan' },
            ...(hasPassword
              ? [{ label: 'Remove password', icon: <IconUnlock />, onClick: () => setPasswordDialog('remove'), title: 'Remove the password from this plan' } as OverflowItem]
              : []),
            { divider: true },
            state.assignments.length === 0
              ? { label: 'Clear chart', icon: <IconTrash />, onClick: clearAssignments, unavailable: true, title: 'The chart is already empty' }
              : { label: 'Clear chart', icon: <IconTrash />, onClick: clearAssignments, danger: true, title: 'Remove all assignments' },
          ]}
        />
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        {/* Chart pane */}
        <div ref={chartScrollRef} className="m-4 mb-6 min-h-0 min-w-0 flex-1 overflow-auto">
          {transposed ? (
            <ChartTransposed
              state={state}
              allWeeks={allWeeks}
              projectsById={projectsById}
              releasesByWeek={releasesByWeek}
              onEditProject={editProject}
              collapsedIterationIds={collapsedIterationIds}
              currentIterationId={currentIterationId}
              currentWeekId={currentWeekId}
              iterationToneById={iterationToneById}
              highlightedProjectId={highlightedProjectId}
              toggleIterationCollapsed={toggleIterationCollapsed}
              renamePerson={renamePerson}
              pastePeople={pastePeople}
              movePerson={movePerson}
              removePerson={removePerson}
              addPerson={addPerson}
              addIteration={addIteration}
              removeIteration={removeIteration}
              setIterationStart={setIterationStart}
              setIterationGoal={setIterationGoal}
              duplicateIteration={duplicateIteration}
              addAssignment={addAssignment}
              addAssignments={addAssignments}
              moveAssignment={moveAssignment}
              setAssignmentMilestone={setAssignmentMilestone}
              removeAssignment={removeAssignment}
              setWeekNote={setWeekNote}
              onTextFocus={onTextFocus}
              onTextBlur={onTextBlur}
            />
          ) : (
            <Chart
              state={state}
              allWeeks={allWeeks}
              projectsById={projectsById}
              releasesByWeek={releasesByWeek}
              onEditProject={editProject}
              collapsedIterationIds={collapsedIterationIds}
              currentIterationId={currentIterationId}
              currentWeekId={currentWeekId}
              iterationToneById={iterationToneById}
              highlightedProjectId={highlightedProjectId}
              toggleIterationCollapsed={toggleIterationCollapsed}
              renamePerson={renamePerson}
              pastePeople={pastePeople}
              movePerson={movePerson}
              removePerson={removePerson}
              addPerson={addPerson}
              addIteration={addIteration}
              removeIteration={removeIteration}
              setIterationStart={setIterationStart}
              setIterationGoal={setIterationGoal}
              duplicateIteration={duplicateIteration}
              addAssignment={addAssignment}
              addAssignments={addAssignments}
              moveAssignment={moveAssignment}
              setAssignmentMilestone={setAssignmentMilestone}
              removeAssignment={removeAssignment}
              setWeekNote={setWeekNote}
              onTextFocus={onTextFocus}
              onTextBlur={onTextBlur}
            />
          )}
        </div>

        {/* Resize grabber (only when expanded) */}
        {!panel.collapsed && (
          <div
            className="group relative z-10 h-2 cursor-row-resize touch-none border-y border-ink-200 bg-ink-50/60"
            onPointerDown={onResizeStart}
            onKeyDown={onResizeKey}
            title="Drag to resize"
            role="separator"
            tabIndex={0}
            aria-label="Resize projects panel"
            aria-orientation="horizontal"
            aria-valuenow={Math.round(panelHeight)}
            aria-valuemin={PANEL_MIN_HEIGHT}
            aria-valuemax={Math.round(panelMax)}
          >
            {/* Invisible 24px hit area around the 8px bar, so a finger can grab it. */}
            <div aria-hidden="true" className="absolute inset-x-0 -top-2 -bottom-2" />
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-[3px] w-9 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-300 opacity-60 transition group-hover:bg-ink-400 group-hover:opacity-100 group-focus-visible:bg-ink-400 group-focus-visible:opacity-100" />
          </div>
        )}

        {/* Projects panel */}
        <div
          className="flex flex-col overflow-hidden border-t border-ink-200 bg-white shadow-[0_-2px_24px_rgba(15,23,42,0.04)] transition-[height] duration-200 ease-out"
          style={{ height: panel.collapsed ? 48 : panelHeight }}
        >
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 overflow-hidden border-b border-ink-200 bg-gradient-to-b from-ink-50/60 to-white px-5 py-2.5">
            <button
              className="-ml-1 flex h-7 w-7 items-center justify-center rounded-md text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
              onClick={() => setPanel(p => ({ ...p, collapsed: !p.collapsed }))}
              title={panel.collapsed ? 'Expand projects' : 'Collapse projects'}
              aria-label="Toggle projects panel"
              aria-expanded={!panel.collapsed}
            >
              <Chevron open={!panel.collapsed} />
            </button>
            <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">
              Projects
            </h2>
            <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink-600">
              {activeInitiatives.length}
            </span>
            {descopedInitiatives.length > 0 && (
              <span
                className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600"
                title={`${descopedInitiatives.length} descoped`}
              >
                +{descopedInitiatives.length} descoped
              </span>
            )}
            {!panel.collapsed && unrankedCount > 0 && (
              <span
                className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                title="Some projects don't have a priority — they sort last"
              >
                {unrankedCount} unranked
              </span>
            )}
            <span className="flex-1" />
            {!panel.collapsed && (
              <div className="ml-auto flex shrink-0 items-center gap-3">
                <label className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[12px] text-ink-600 hover:bg-ink-100">
                  <input
                    type="checkbox"
                    checked={showWhatFits}
                    onChange={e => setShowWhatFits(e.target.checked)}
                    className="h-3.5 w-3.5"
                  />
                  Show what fits
                </label>
                <button
                  ref={addProjectRef}
                  type="button"
                  onClick={() => {
                    const id = addProject();
                    setIsAddingProject(true);
                    setEditingProjectId(id);
                  }}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-brand-600 px-3 text-[12px] font-semibold text-[#fff] shadow-sm transition hover:bg-[#6d28d9] active:scale-[0.98]"
                >
                  <span aria-hidden="true" className="text-[14px] leading-none">+</span> Add project
                </button>
              </div>
            )}
          </div>
          {!panel.collapsed && activeInitiatives.length > 0 && (
            <div className="shrink-0 border-b border-ink-100 px-5 py-2.5">
              <CapacityBars
                info={cap}
                initiatives={activeInitiatives}
                onConfigureQuarter={() => setQuarterModalOpen(true)}
                highlightedProjectId={highlightedProjectId}
                onHoverProject={setHoveredProjectId}
              />
            </div>
          )}
          {!panel.collapsed && (
            <div ref={projectListRef} className="flex-1 overflow-auto">
              <PrioritizationTable
                initiatives={activeInitiatives}
                descopedCount={descopedInitiatives.length}
                people={state.people}
                peopleById={peopleById}
                capacityEM={cap.capacityEM}
                demandEM={cap.demandEM}
                fitMarkerIndex={fitMarkerIndex}
                showWhatFits={showWhatFits}
                addInitiative={() => {
                  if (panel.collapsed) setPanel(p => ({ ...p, collapsed: false }));
                  const id = addProject();
                  setIsAddingProject(true);
                  setEditingProjectId(id);
                }}
                updateProject={updateProject}
                descopeInitiative={id => {
                  markProjectRowRemoved(id, 'button[data-descope-project]');
                  descopeProject(id);
                }}
                removeInitiative={id => {
                  markProjectRowRemoved(id, 'button[data-delete-project]');
                  removeProject(id);
                }}
                moveProjectToIndex={moveProjectToIndex}
                plannedEMByProject={cap.plannedEMByProject}
                doneProjectIds={doneProjectIds}
                onEdit={editProject}
                highlightedProjectId={highlightedProjectId}
                onHoverProject={setHoveredProjectId}
                onFocusProject={setFocusedProjectId}
              />
              {descopedInitiatives.length > 0 && (
                <DescopedDrawer
                  descoped={descopedInitiatives}
                  descopedEM={cap.descopedEM}
                  restoreInitiative={id => removeDescoped('restore', id)}
                  removeInitiative={id => removeDescoped('delete', id)}
                  onEdit={editProject}
                />
              )}
            </div>
          )}
        </div>
        {/* One bottom-center stack, so the undo toast sits above the offline banner instead of covering it.
            Inside <main> so landmark navigation reaches the toast's Undo; it's fixed, so layout is unchanged. */}
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-[5vw] [&>*]:pointer-events-auto">
          {undoToast && canUndoToast(undoStackRef.current, undoToast) && (
            <UndoToast
              id={undoToast.id}
              message={undoToast.message}
              onUndo={undoFromToast}
              onDismiss={dismissUndoToast}
            />
          )}
          <OfflineBanner offline={offline} />
        </div>
      </main>
    </div>
    {quarterModalOpen && (
      <QuarterModal
        open={quarterModalOpen}
        onClose={() => setQuarterModalOpen(false)}
        info={cap}
        updateQuarter={updateQuarter}
        editQuarterText={editQuarterText}
        addBuffer={addBuffer}
        updateBuffer={updateBuffer}
        editBufferText={editBufferText}
        onTextFocus={onTextFocus}
        onTextBlur={onTextBlur}
        onNumberFocus={onNumberFocus}
        onNumberBlur={onNumberBlur}
        removeBuffer={removeBuffer}
        installDefaultBuffers={installDefaultBuffers}
        saveDefaultQuarter={saveDefaultQuarter}
      />
    )}
    {editingProject && (
      <ProjectEditModal
        project={editingProject}
        initialField={editingField}
        people={state.people}
        plannedEM={cap.plannedEMByProject[editingProject.id] ?? 0}
        onUpdate={patch => updateProject(editingProject.id, patch)}
        onTextFocus={onTextFocus}
        onTextBlur={onTextBlur}
        onAddMilestones={items => addMilestones(editingProject.id, items)}
        onSyncMilestones={found => syncMilestones(editingProject.id, found)}
        onUpdateMilestone={(milestoneId, patch) => updateMilestone(editingProject.id, milestoneId, patch)}
        onRemoveMilestone={milestoneId => removeMilestone(editingProject.id, milestoneId)}
        assignedByMilestone={assignedByMilestone}
        onRemove={() => {
          // The editor's focus-return target (the row's name button) goes with the row.
          markProjectRowRemoved(editingProject.id, 'button[data-edit-project]');
          // A collapsed panel renders no rows or Add project button to move focus to.
          if (panel.collapsed) setPanel(p => ({ ...p, collapsed: false }));
          removeProject(editingProject.id);
        }}
        onClose={() => {
          // Unmounting the focused field fires no blur, so record its pending text edit now.
          onTextBlur();
          setEditingProjectId(null);
          setIsAddingProject(false);
        }}
        isNew={isAddingProject}
        slug={slug}
        projects={state.projects}
      />
    )}
    {passwordDialog && (
      <PasswordDialog
        mode={passwordDialog}
        hasPassword={hasPassword}
        onClose={() => setPasswordDialog(null)}
        onSaved={onPasswordSaved}
        changePassword={changePassword}
      />
    )}
    {markdownToCopy !== null && (
      <CopyMarkdownDialog markdown={markdownToCopy} onClose={closeCopyMarkdown} />
    )}
    </>
  );
}

/* ============================================================ */
/* Brand + tiny widgets                                          */
/* ============================================================ */

function Presence({ conn, peers, offline }: { conn: ConnState; peers: number; offline: boolean }) {
  const { tone, label, title } = presenceLabel(conn, peers, offline);
  const dotColor =
    tone === 'live' ? 'bg-emerald-500'
    : tone === 'connecting' ? 'bg-amber-500 animate-pulse'
    : 'bg-rose-500';
  return (
    <div
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 text-[11px] font-medium text-ink-600 shadow-sm"
      title={title}
    >
      <span className={'h-2 w-2 rounded-full ' + dotColor} />
      {label}
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      className={'transition-transform duration-200 ' + (open ? '' : '-rotate-90')}
      aria-hidden
    >
      <path d="M3 5l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const UNDO_SHORTCUTS = undoShortcuts(isApplePlatform(browserPlatform()));

function IconToolbarButton(props: {
  children: React.ReactNode;
  onClick?: () => void;
  title?: string;
  disabled?: boolean;
  label?: string;
  keyShortcuts?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={props.buttonRef}
      type="button"
      onClick={props.disabled ? undefined : props.onClick}
      title={props.title}
      disabled={props.disabled}
      aria-label={props.label}
      aria-keyshortcuts={props.keyShortcuts}
      className={
        'inline-flex h-7 w-7 items-center justify-center rounded-md text-[14px] leading-none transition active:scale-[0.92] ' +
        (props.disabled
          ? 'text-ink-300 cursor-not-allowed'
          : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900')
      }
    >
      {props.children}
    </button>
  );
}

type OverflowItem =
  | { divider: true; label?: undefined; onClick?: undefined; title?: undefined; danger?: undefined; disabled?: undefined; unavailable?: undefined; icon?: undefined; sectionLabel?: undefined }
  // `unavailable` greys the item out like `disabled` but keeps it focusable (aria-disabled), ignoring clicks.
  | { divider?: false; sectionLabel?: undefined; label: string; onClick: () => void; title?: string; danger?: boolean; disabled?: boolean; unavailable?: boolean; icon?: React.ReactNode }
  | { sectionLabel: string; divider?: undefined; label?: undefined; onClick?: undefined; title?: undefined; danger?: undefined; disabled?: undefined; unavailable?: undefined; icon?: undefined };

/* Compact 14×14 line icons used in the overflow menu. */
const iconSvg = (path: React.ReactNode) => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {path}
  </svg>
);
const IconUndo = () => iconSvg(<><path d="M5.5 3.5L2.5 6.5l3 3" /><path d="M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7" /></>);
const IconRedo = () => iconSvg(<><path d="M10.5 3.5l3 3-3 3" /><path d="M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H9" /></>);
const IconDownload = () => iconSvg(<><path d="M8 2.5v8" /><path d="M4.5 7L8 10.5 11.5 7" /><path d="M3 13.5h10" /></>);
const IconArrowLeft = () => iconSvg(<><path d="M12.5 8H3.5" /><path d="M7 4l-3.5 4L7 12" /></>);
const IconArrowRight = () => iconSvg(<><path d="M3.5 8h9" /><path d="M9 4l3.5 4L9 12" /></>);
const IconDuplicate = () => iconSvg(<><rect x="5.5" y="5.5" width="8" height="8" rx="1.25" /><path d="M10.5 3.5v-.75c0-.69-.56-1.25-1.25-1.25h-5.5c-.69 0-1.25.56-1.25 1.25v5.5c0 .69.56 1.25 1.25 1.25h.75" /></>);
const IconLink = () => iconSvg(<>
  <path d="M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2.1-2.1a2.75 2.75 0 0 0-3.9-3.9l-.85.85" />
  <path d="M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2.1 2.1a2.75 2.75 0 0 0 3.9 3.9l.85-.85" />
</>);
const IconGear = () => iconSvg(<>
  <path d="M6.86 3.24L7.08 1.56L8.92 1.56L9.14 3.24L10.56 3.82L11.9 2.8L13.2 4.1L12.18 5.44L12.76 6.86L14.44 7.08L14.44 8.92L12.76 9.14L12.18 10.56L13.2 11.9L11.9 13.2L10.56 12.18L9.14 12.76L8.92 14.44L7.08 14.44L6.86 12.76L5.44 12.18L4.1 13.2L2.8 11.9L3.82 10.56L3.24 9.14L1.56 8.92L1.56 7.08L3.24 6.86L3.82 5.44L2.8 4.1L4.1 2.8L5.44 3.82z" />
  <circle cx="8" cy="8" r="2" />
</>);
const IconAlert = () => iconSvg(<>
  <path d="M8 2.5L14.5 13.5h-13L8 2.5z" />
  <path d="M8 6.5v3" />
  <path d="M8 11.5v.5" />
</>);
const IconClipboard = () => iconSvg(<>
  <rect x="4" y="3" width="8" height="11" rx="1.25" />
  <rect x="6" y="1.5" width="4" height="2.5" rx="0.75" fill="currentColor" stroke="none" />
</>);
const IconCalendar = () => iconSvg(<>
  <rect x="2.5" y="3.5" width="11" height="10" rx="1.25" />
  <path d="M2.5 6.5h11" /><path d="M5.5 2v3" /><path d="M10.5 2v3" />
</>);
const IconSwap = () => iconSvg(<>
  <path d="M3 5h9" />
  <path d="M9.5 2.5L12 5L9.5 7.5" />
  <path d="M13 11H4" />
  <path d="M6.5 8.5L4 11l2.5 2.5" />
</>);
const IconSun = () => iconSvg(<>
  <circle cx="8" cy="8" r="2.75" />
  <path d="M8 1.5v1.5M8 13v1.5M1.5 8h1.5M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
</>);
const IconMoon = () => iconSvg(<path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" fill="currentColor" stroke="none" />);
const IconLock = () => iconSvg(<>
  <rect x="3.5" y="7" width="9" height="6.5" rx="1.25" />
  <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
</>);
const IconUnlock = () => iconSvg(<>
  <rect x="3.5" y="7" width="9" height="6.5" rx="1.25" />
  <path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-0.6" />
</>);
const IconTrash = () => iconSvg(<>
  <path d="M2.5 4.5h11" />
  <path d="M5 4.5V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1.5" />
  <path d="M3.75 4.5l.75 9a1 1 0 0 0 1 .9h5a1 1 0 0 0 1-.9l.75-9" />
</>);

function OverflowMenu(props: { items: OverflowItem[] }) {
  const [open, setOpen] = useState(false);
  const idBase = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  // Indexes of items whose label still doesn't fit (e.g. at a larger font size); their tooltip leads with the full label.
  const [cutLabels, setCutLabels] = useState<ReadonlySet<number>>(() => new Set());

  useLayoutEffect(() => {
    if (!open || !popRef.current) return;
    const cut = new Set<number>();
    popRef.current.querySelectorAll<HTMLElement>('[data-menu-label]').forEach(span => {
      if (span.scrollWidth > span.clientWidth) cut.add(Number(span.dataset.menuLabel));
    });
    setCutLabels(prev => (prev.size === cut.size && [...cut].every(i => prev.has(i)) ? prev : cut));
  }, [open, props.items]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current?.contains(e.target as Node)) return;
      if (btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!isPlainEscape(e)) return;
      if (popRef.current?.contains(document.activeElement)) btnRef.current?.focus();
      setOpen(false);
    };
    // Keyboard focus moving elsewhere closes the menu and stays where it went.
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        title="More options"
        aria-label="More options"
        aria-expanded={open}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[16px] leading-none text-ink-500 transition hover:bg-ink-100 hover:text-ink-900 active:scale-[0.92]"
      >
        ⋯
      </button>
      {open && (
        <div
          ref={popRef}
          className="anim-pop-in absolute right-0 top-9 z-50 w-68 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-ink-200 bg-white py-1.5 shadow-xl shadow-backdrop/10"
        >
          {menuSections(props.items).map(section => {
            const buttons = section.entries.map(({ item, i }) => renderItem(item, i));
            if (section.divider) return <div key={section.key} className="my-1 border-t border-ink-100" />;
            if (section.label === undefined) return <React.Fragment key={section.key}>{buttons}</React.Fragment>;
            const headingId = `${idBase}-section-${section.key}`;
            return (
              <div key={section.key} role="group" aria-labelledby={headingId}>
                <div id={headingId} className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">
                  {section.label}
                </div>
                {buttons}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  function renderItem(item: OverflowItem, i: number) {
            return (
              <button
                key={i}
                type="button"
                title={cutLabels.has(i) ? (item.title ? `${item.label}\n${item.title}` : item.label) : item.title}
                disabled={item.disabled}
                aria-disabled={item.unavailable || undefined}
                onClick={() => {
                  if (item.unavailable) return;
                  setOpen(false); btnRef.current?.focus(); item.onClick?.();
                }}
                className={
                  // The panel's overflow-hidden clips an outside focus ring, so focus is drawn inside the item.
                  'flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset ' +
                  (item.disabled
                    ? 'cursor-default text-ink-400'
                    : item.unavailable
                    ? 'cursor-default text-ink-400 focus-visible:bg-ink-100 focus-visible:ring-brand-400'
                    : item.danger
                    ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 focus-visible:bg-rose-50 focus-visible:ring-rose-400'
                    : 'text-ink-700 hover:bg-ink-100 hover:text-ink-900 focus-visible:bg-ink-100 focus-visible:text-ink-900 focus-visible:ring-brand-400')
                }
              >
                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-ink-500" aria-hidden>
                  {item.icon}
                </span>
                <span className="flex-1 truncate" data-menu-label={i}>{item.label}</span>
              </button>
            );
  }
}

type MenuSection = { key: number; label?: string; divider?: boolean; entries: { item: OverflowItem; i: number }[] };

// Splits the menu into its headed sections, so each heading can label a group of the items under it.
function menuSections(items: OverflowItem[]): MenuSection[] {
  const sections: MenuSection[] = [];
  let current: MenuSection | null = null;
  items.forEach((item, i) => {
    if (item.divider) {
      sections.push({ key: i, divider: true, entries: [] });
      current = null;
    } else if (item.sectionLabel) {
      current = { key: i, label: item.sectionLabel, entries: [] };
      sections.push(current);
    } else {
      if (!current) {
        current = { key: i, entries: [] };
        sections.push(current);
      }
      current.entries.push({ item, i });
    }
  });
  return sections;
}

function PasswordDialog(props: {
  mode: PasswordDialogMode;
  hasPassword: boolean;
  onClose: () => void;
  onSaved: (mode: PasswordDialogMode) => void;
  changePassword: (args: { currentPassword?: string; newPassword: string | null }) => Promise<
    { ok: true } | { ok: false; error: PasswordError; message?: string }
  >;
}) {
  const { mode, hasPassword, onClose, onSaved, changePassword } = props;
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [err, setErr] = useState<{ text: string; field?: 'current' | 'new' | 'confirm'; seq: number } | null>(null);
  // A fresh key per error remounts the alert, so a repeated message is announced again.
  const errSeq = useRef(0);
  const currentRef = useRef<HTMLInputElement | null>(null);
  const newRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  // Focus the field the error is about (else the first field), since a disabled
  // submit button drops keyboard focus to the page.
  const showErr = (text: string, field?: 'current' | 'new' | 'confirm') => {
    setErr({ text, field, seq: ++errSeq.current });
    const target = field === 'current' ? currentRef : field === 'new' ? newRef : field === 'confirm' ? confirmRef : null;
    (target?.current ?? currentRef.current ?? newRef.current)?.focus();
  };
  const errProps = (field: 'current' | 'new' | 'confirm') =>
    err?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'password-dialog-error' } : {};
  const [submitting, setSubmitting] = useState(false);

  const title = mode === 'set' ? 'Set a password' : mode === 'change' ? 'Change password' : 'Remove password';
  const accent = mode === 'remove' ? 'rose' : 'brand';

  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement | null>(null);
  useModalFocus(dialogRef);
  // Focus the first field after useModalFocus has recorded the opener, so
  // closing returns focus there (an autoFocus prop would focus too early).
  useEffect(() => { firstFieldRef.current?.focus(); }, []);

  // Esc to close.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (isPlainEscape(e) && !submitting) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, submitting]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErr(null);

    if (mode !== 'set' && hasPassword && !currentPw) {
      showErr('Enter the current password.', 'current');
      return;
    }
    if (mode !== 'remove') {
      if (newPw.length < 4) {
        showErr('Password must be at least 4 characters.', 'new');
        return;
      }
      if (newPw.length > 256) {
        showErr('Password must be at most 256 characters.', 'new');
        return;
      }
      if (newPw !== confirmPw) {
        showErr('Passwords do not match.', 'confirm');
        return;
      }
    }

    setSubmitting(true);
    const result = await changePassword({
      currentPassword: hasPassword ? currentPw : undefined,
      newPassword: mode === 'remove' ? null : newPw,
    });
    setSubmitting(false);
    if (!result.ok) {
      if (result.error === 'auth_required') showErr('Current password is incorrect.', 'current');
      else if (result.error === 'password_too_short') showErr(result.message ?? 'Password must be at least 4 characters.', 'new');
      else if (result.error === 'password_too_long') showErr(result.message ?? 'Password must be at most 256 characters.', 'new');
      else showErr(result.message ?? 'Something went wrong. Try again.');
      return;
    }
    onClose();
    onSaved(mode);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-backdrop/40 dark:bg-backdrop/60 p-6 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-dialog-title"
        aria-describedby={mode === 'change' ? undefined : 'password-dialog-desc'}
        tabIndex={-1}
        className="w-full max-w-sm rounded-2xl border border-ink-200 bg-white p-6 shadow-2xl shadow-backdrop/30 outline-none"
      >
        <form onSubmit={submit}>
        <h2 id="password-dialog-title" className="text-[16px] font-semibold text-ink-900">{title}</h2>
        {mode === 'set' && (
          <p id="password-dialog-desc" className="mt-1 text-[12.5px] text-ink-500">
            Anyone visiting this plan will need the password before they can view or edit it.
            <span className="mt-2 block rounded-md bg-amber-50 px-2.5 py-1.5 text-[11.5px] text-amber-800">
              ⚠ There is no recovery if forgotten — choose something memorable or save it somewhere safe.
            </span>
          </p>
        )}
        {mode === 'remove' && (
          <p id="password-dialog-desc" className="mt-1 text-[12.5px] text-ink-500">
            Anyone with the plan URL will be able to view and edit it again.
          </p>
        )}

        {hasPassword && (
          <label className="mt-4 block">
            <span className="mb-1 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-500">Current password</span>
            <input
              type="password"
              autoComplete="current-password"
              ref={(el) => { firstFieldRef.current = el; currentRef.current = el; }}
              value={currentPw}
              onChange={e => setCurrentPw(e.target.value)}
              {...errProps('current')}
              className="block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
            />
          </label>
        )}

        {mode !== 'remove' && (
          <>
            <label className="mt-3 block">
              <span className="mb-1 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-500">New password</span>
              <input
                type="password"
                autoComplete="new-password"
                ref={(el) => { newRef.current = el; if (!hasPassword) firstFieldRef.current = el; }}
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                {...errProps('new')}
                className="block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
              />
            </label>
            <label className="mt-3 block">
              <span className="mb-1 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-500">Confirm new password</span>
              <input
                type="password"
                autoComplete="new-password"
                ref={confirmRef}
                value={confirmPw}
                onChange={e => setConfirmPw(e.target.value)}
                {...errProps('confirm')}
                className="block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
              />
            </label>
          </>
        )}

        {err && (
          <div key={err.seq} id="password-dialog-error" role="alert" className="mt-3 rounded-md bg-rose-50 px-2.5 py-1.5 text-[12px] text-rose-700">{err.text}</div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="inline-flex h-9 items-center rounded-lg px-3 text-[12.5px] font-medium text-ink-600 transition hover:bg-ink-100 hover:text-ink-900 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className={
              'inline-flex h-9 items-center rounded-lg px-4 text-[12.5px] font-semibold text-[#fff] shadow-sm transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 ' +
              (accent === 'rose'
                ? 'bg-rose-600 hover:bg-[#be123c]'
                : 'bg-brand-600 hover:bg-[#6d28d9]')
            }
          >
            {submitting
              ? (mode === 'remove' ? 'Removing…' : 'Saving…')
              : (mode === 'set' ? 'Set password' : mode === 'change' ? 'Change password' : 'Remove password')}
          </button>
        </div>
        </form>
      </div>
    </div>
  );
}

// 24 × 24 px so each Move button meets WCAG 2.5.8's minimum target size on touch screens; the glyph stays small.
const MOVE_PERSON_BUTTON_CLASS =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[9px] leading-none text-ink-500 hover:bg-ink-100 hover:text-ink-700 disabled:invisible';

function IconButton(props: {
  onClick?: (e: React.MouseEvent) => void;
  title?: string;
  ariaLabel?: string;
  danger?: boolean;
  className?: string;
  dataAttrs?: Record<`data-${string}`, string>;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      {...props.dataAttrs}
      onClick={props.onClick}
      title={props.title}
      aria-label={props.ariaLabel}
      className={
        'inline-flex h-[22px] w-[22px] items-center justify-center rounded text-[14px] leading-none text-ink-500 transition ' +
        (props.danger
          ? 'hover:bg-rose-50 hover:text-rose-600 dark:hover:text-rose-400'
          : 'hover:bg-ink-100 hover:text-ink-800') +
        (props.className ? ' ' + props.className : '')
      }
    >
      <span aria-hidden="true">{props.children}</span>
    </button>
  );
}

/* ============================================================ */
/* Chart                                                         */
/* ============================================================ */

const DuplicateIcon = () => (
  <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden>
    <rect x="4.5" y="4.5" width="7.5" height="7.5" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
    <path d="M2.5 9.5V3a1 1 0 0 1 1-1H10" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
  </svg>
);

function IterationGoal(props: {
  iterationNumber: number;
  goal?: string;
  onChange: (s: string) => void;
  onTextFocus: () => void;
  onTextBlur: () => void;
  className?: string;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(props.goal ?? '');
  useEffect(() => {
    if (!editing) setValue(props.goal ?? '');
  }, [props.goal, editing]);

  // Escape blurs the input, and blur commits synchronously before React
  // re-renders, so the cancel has to be visible to `commit` through a ref.
  const cancelledRef = useRef(false);
  // Enter and Escape unmount the input, so focus goes back to the button
  // instead of dropping to the page; other blurs leave focus where it went.
  const buttonRef = useRef<HTMLButtonElement>(null);
  const refocusButton = useRef(false);
  useEffect(() => {
    if (!editing && refocusButton.current) {
      refocusButton.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);
  const commit = () => {
    const cancelled = cancelledRef.current;
    cancelledRef.current = false;
    setEditing(false);
    props.onTextBlur();
    if (cancelled) {
      setValue(props.goal ?? '');
      return;
    }
    if (value.trim() !== (props.goal ?? '')) props.onChange(value);
  };

  const className = props.className ?? '';
  if (editing) {
    return (
      <input
        autoFocus
        value={value}
        onChange={e => setValue(e.target.value)}
        onFocus={props.onTextFocus}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter' && !isImeEnter(e)) {
            // Otherwise the Enter would also click the button focused below.
            e.preventDefault();
            refocusButton.current = true;
            (e.currentTarget as HTMLInputElement).blur();
          }
          if (isPlainEscape(e)) {
            cancelledRef.current = true;
            refocusButton.current = true;
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        placeholder={props.placeholder ?? 'Goal for this iteration…'}
        aria-label={`Iteration ${props.iterationNumber} goal`}
        className={
          'min-w-0 rounded border border-current/30 bg-white/40 px-1.5 py-px text-[10.5px] font-medium tracking-normal normal-case outline-none focus:border-current/60 focus:bg-white/70 ' +
          className
        }
        onClick={e => e.stopPropagation()}
      />
    );
  }
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={e => { e.stopPropagation(); setEditing(true); }}
      title={props.goal ? `${props.goal}\nClick to edit iteration ${props.iterationNumber} goal` : `Add a goal for iteration ${props.iterationNumber}`}
      aria-label={props.goal ? `Edit iteration ${props.iterationNumber} goal: ${props.goal}` : `Add a goal for iteration ${props.iterationNumber}`}
      className={
        'min-w-0 truncate rounded px-1.5 py-px text-left text-[10.5px] font-medium tracking-normal normal-case transition hover:bg-white/50 ' +
        (props.goal ? 'opacity-90 ' : 'italic ' + ITER_REVEAL + ' ') +
        className
      }
    >
      {props.goal || '+ goal'}
    </button>
  );
}

/** A bar's label sits on its first week. When that week is scrolled behind the
 *  frozen headers, show the label on the week at the edge instead. */
function useRunLabelReveal(scrollRef: React.RefObject<HTMLElement | null>, vertical: boolean) {
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const corner = scroller.querySelector('[data-chart-corner]');
      if (!corner) return;
      const box = corner.getBoundingClientRect();
      const edge = vertical ? box.bottom : box.right;
      scroller.querySelectorAll<HTMLElement>('[data-run-cont]').forEach(el => {
        // Label the segment whose cell holds the first readable stretch of
        // the bar past the sticky corner.
        const r = (el.closest('td') ?? el).getBoundingClientRect();
        const line = edge + (vertical ? 24 : 48);
        el.toggleAttribute(
          'data-show-label',
          vertical ? r.top < line && r.bottom > line : r.left < line && r.right > line,
        );
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    schedule();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(scroller, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
    };
  }, [scrollRef, vertical]);
}

/** Lane layout for drawing consecutive weeks of the same work as one bar. */
function useRunLayout(
  assignments: Assignment[],
  iterationRows: { isCollapsed: boolean; weeks: WeekInfo[] }[],
  projectsById: Record<ID, Project>,
): RunLayout {
  return useMemo(
    () => layoutRuns(
      assignments,
      iterationRows.flatMap(row => row.isCollapsed ? [null] : row.weeks.map(w => w.id)),
      {
        isBlocker: a => isUnavailable(a.projectId),
        isTall: a => !isSentinel(a.projectId) && !!milestoneOf(lookupProject(projectsById, a.projectId), a.milestoneId),
      },
    ),
    [assignments, iterationRows, projectsById],
  );
}

// Always shown on touch screens, including touch laptops that report `hover: hover`.
const ITER_REVEAL =
  'opacity-0 group-hover/iter:opacity-100 group-focus-within/iter:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100';

/** Iteration header controls: compact for a mouse, a 24 × 24 px tap target
 *  that never shrinks to fit a narrow header on any touch screen, including
 *  touch laptops whose mouse makes them report `hover: hover`. */
const ITER_CONTROL_SIZE =
  'h-4 w-4 [@media(hover:none)]:h-6 [@media(hover:none)]:w-6 [@media(hover:none)]:shrink-0 [@media(any-pointer:coarse)]:h-6 [@media(any-pointer:coarse)]:w-6 [@media(any-pointer:coarse)]:shrink-0';

// The start-date input is invisible (stretched over the calendar icon), so its
// label draws the keyboard focus ring.
const ITER_DATE_FOCUS = 'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400';

/** An iteration's start-date field. Typed dates apply once, on blur or Enter,
 *  so partial values (Chrome reports one per segment and year digit) never
 *  move the plan or add undo steps; a date picked with the picker applies
 *  right away, even after typing (opening the picker ends typing). */
function IterationStartInput(props: { startDate: string; onCommit: (isoDate: string) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const typing = useRef(false);
  const commit = (value: string | null) => {
    typing.current = false;
    setDraft(null);
    const date = value === null ? null : completeDateInput(value);
    if (date && date !== props.startDate) props.onCommit(date);
  };
  return (
    <input
      type="date"
      min="0001-01-01"
      max="9999-12-31"
      value={draft ?? props.startDate}
      onKeyDown={e => {
        if (e.key === 'Enter') commit(draft);
        else if (isPlainEscape(e)) {
          typing.current = false;
          setDraft(null);
        } else if (e.key === 'F4' || e.key === ' ' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
          // Opens the picker, whose choice applies right away even after typing.
          typing.current = false;
        } else if (!e.altKey && ((e.key.length === 1 && e.key !== ' ') || ['ArrowUp', 'ArrowDown', 'Backspace', 'Delete'].includes(e.key))) {
          typing.current = true;
        }
      }}
      onChange={e => {
        const value = e.currentTarget.value;
        if (typing.current) setDraft(value);
        else commit(value);
      }}
      onPointerDown={() => {
        typing.current = false;
      }}
      onBlur={() => commit(draft)}
      className="absolute inset-0 cursor-pointer opacity-0"
      aria-label={props.label}
    />
  );
}

// Pasting several lines into a person's name adds a person per line, and a single
// spreadsheet row keeps only its first cell (see pastedNames).
function pasteNamesInto(
  e: React.ClipboardEvent<HTMLInputElement>,
  id: ID,
  pastePeople: (id: ID, name: string, more: string[]) => void,
) {
  const names = pastedNames(e.clipboardData.getData('text/plain'));
  if (!names) return;
  e.preventDefault();
  const input = e.currentTarget;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const [first, ...more] = names;
  // Assign through the value setter (not setRangeText) so React's value tracker sees
  // the new name, then put the caret right after the first name, as a native paste would.
  const next = input.value.slice(0, start) + first + input.value.slice(end);
  input.value = next;
  input.setSelectionRange(start + first.length, start + first.length);
  pastePeople(id, next, more);
}

// A move that lands the person first or last disables the pressed button,
// which would drop focus to the page; keep it on the row's other move button.
function movePersonKeepingFocus(
  e: React.MouseEvent<HTMLButtonElement>,
  movePerson: (id: ID, dir: -1 | 1) => void,
  id: ID,
  dir: -1 | 1,
  landsOnEdge: boolean,
) {
  const button = e.currentTarget;
  const other = (dir === -1 ? button.nextElementSibling : button.previousElementSibling) as HTMLElement | null;
  movePerson(id, dir);
  if (landsOnEdge && other) requestAnimationFrame(() => other.focus());
}

/**
 * Removes an iteration from its header's Remove button and, once it's gone,
 * moves focus to the Remove button that took its place, else the previous one,
 * else Add iteration, so keyboard users aren't dropped to the page. After Add
 * iteration, scrolls the new iteration's header and the Add button into view.
 */
function useIterationRemovalFocus(iterationCount: number, remove: (id: ID) => void, add: () => void) {
  const addIterationRef = useRef<HTMLButtonElement>(null);
  const removedAt = useRef<number | null>(null);
  // The iteration count when Add iteration was pressed, so only the render
  // showing that add scrolls (not a later remote or undo change).
  const addedFrom = useRef<number | null>(null);
  useLayoutEffect(() => {
    const from = addedFrom.current;
    addedFrom.current = null;
    if (from === null || iterationCount <= from) return;
    const button = addIterationRef.current;
    const headers = button?.closest('table')?.querySelectorAll('button[data-remove-iteration]');
    const header = headers?.[headers.length - 1]?.closest('th, td');
    const nearest = { block: 'nearest', inline: 'nearest' } as const;
    header?.scrollIntoView(nearest);
    button?.scrollIntoView(nearest);
  }, [iterationCount]);
  useEffect(() => {
    if (removedAt.current === null) return;
    const i = removedAt.current;
    removedAt.current = null;
    const add = addIterationRef.current;
    focusAfterRemoval(add?.closest('table') ?? null, 'button[data-remove-iteration]', i, add);
  }, [iterationCount]);
  const removeIteration = (id: ID, index: number) => {
    removedAt.current = index;
    remove(id);
  };
  const addIteration = () => {
    addedFrom.current = iterationCount;
    add();
  };
  return { addIterationRef, removeIteration, addIteration };
}

/**
 * Returns a handler for a person's Remove button that, once the removal
 * renders, moves focus to a neighboring person's Remove button, else the
 * chart's Add person button, so keyboard users don't land on the page.
 */
function usePersonRemovalFocus(peopleCount: number) {
  const pending = useRef<{ table: HTMLTableElement; index: number } | null>(null);
  useEffect(() => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    focusAfterRemoval(p.table, 'button[data-remove-person]', p.index, p.table.querySelector<HTMLElement>('button[data-add-person]'));
  }, [peopleCount]);
  return (e: React.MouseEvent, index: number) => {
    const table = (e.currentTarget as HTMLElement).closest('table');
    if (table) pending.current = { table, index };
  };
}

function Chart(props: {
  state: State;
  allWeeks: WeekInfo[];
  projectsById: Record<ID, Project>;
  releasesByWeek: Record<string, ScheduledRelease[]>;
  onEditProject: (id: ID) => void;
  collapsedIterationIds: Set<ID>;
  currentIterationId: ID | null;
  currentWeekId: string | null;
  iterationToneById: Record<ID, IterationTone>;
  highlightedProjectId: ID | null;
  toggleIterationCollapsed: (id: ID) => void;
  renamePerson: (id: ID, name: string) => void;
  movePerson: (id: ID, dir: -1 | 1) => void;
  removePerson: (id: ID) => void;
  addPerson: (name?: string) => void;
  pastePeople: (id: ID, name: string, more: string[]) => void;
  addIteration: () => void;
  removeIteration: (id: ID) => void;
  setIterationStart: (id: ID, isoDate: string) => void;
  setIterationGoal: (id: ID, goal: string) => void;
  duplicateIteration: (id: ID) => void;
  addAssignment: (personId: ID, weekId: string, projectId: ID, milestoneId?: ID) => void;
  addAssignments: (personId: ID, weekIds: string[], projectId: ID, milestoneId?: ID) => void;
  moveAssignment: (assignmentId: ID, personId: ID, weekId: string) => void;
  setAssignmentMilestone: (assignmentId: ID, milestoneId: ID | undefined) => void;
  removeAssignment: (id: ID) => void;
  setWeekNote: (weekId: string, text: string) => void;
  onTextFocus: () => void;
  onTextBlur: () => void;
}) {
  const { state, allWeeks, projectsById } = props;
  const focusAfterPersonRemoval = usePersonRemovalFocus(state.people.length);
  const assignmentIndex = useMemo(() => indexAssignments(state.assignments), [state.assignments]);
  const { addIterationRef, removeIteration, addIteration } = useIterationRemovalFocus(state.iterations.length, props.removeIteration, props.addIteration);
  const [picker, setPicker] = useState<{ personId: ID; weekId: string; rect: DOMRect } | null>(null);
  const pickerCellGone = !!picker && !isChartCell(state, picker.personId, picker.weekId);
  useEffect(() => {
    if (pickerCellGone) setPicker(null);
  }, [pickerCellGone]);
  const iterationRows = useMemo(
    () => state.iterations.map((iter, idx) => ({
      iter,
      idx,
      tone: props.iterationToneById[iter.id] ?? 'future',
      isCollapsed: props.collapsedIterationIds.has(iter.id),
      weeks: allWeeks.filter(w => w.iterationId === iter.id),
    })),
    [allWeeks, props.collapsedIterationIds, props.iterationToneById, state.iterations],
  );
  const visibleWeeks = useMemo(
    () => iterationRows.flatMap(row => row.isCollapsed ? [] : row.weeks),
    [iterationRows],
  );
  const visibleWeekIndexById = useMemo(() => {
    const indexById: Record<string, number> = {};
    visibleWeeks.forEach((week, idx) => {
      indexById[week.id] = idx;
    });
    return indexById;
  }, [visibleWeeks]);
  const timelineColumnCount = iterationRows.reduce(
    (count, row) => count + (row.isCollapsed ? 1 : row.weeks.length),
    0,
  );
  const runLayout = useRunLayout(state.assignments, iterationRows, projectsById);

  /* ------ Click-drag-to-extend ------
   * When the user grabs the right edge of a chip and drags right, we add
   * assignments for the same project in the consecutive weeks they hover.
   * Live preview is stored in `extending`; we commit on pointerup (mouse, touch or pen).
   */
  const [extending, setExtending] = useState<null | {
    personId: ID;
    projectId: ID;
    milestoneId?: ID;
    fromIdx: number;
    toIdx: number;
  }>(null);

  const startExtend = (personId: ID, projectId: ID, milestoneId: ID | undefined, weekId: string, pointerId: number) => {
    const fromIdx = visibleWeeks.findIndex(w => w.id === weekId);
    if (fromIdx === -1) return;
    setExtending({ personId, projectId, milestoneId, fromIdx, toIdx: fromIdx });
    let toIdx = fromIdx;

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest(
        '[data-cell="1"]',
      ) as HTMLElement | null;
      if (!el) return;
      if (el.dataset.pid !== personId) return;
      const idx = visibleWeeks.findIndex(w => w.id === el.dataset.wid);
      if (idx < fromIdx) return; // only extend forward
      toIdx = idx;
      setExtending(prev => (prev && prev.toIdx !== idx ? { ...prev, toIdx: idx } : prev));
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setExtending(null);
      // A cancelled pointer (e.g. the browser took over the touch) adds nothing.
      if (e.type === 'pointercancel') return;
      const weekIds = visibleWeeks.slice(fromIdx + 1, toIdx + 1).map(w => w.id);
      if (weekIds.length > 0) props.addAssignments(personId, weekIds, projectId, milestoneId);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // The week header row sticks just below the iteration row, whose height depends on its content.
  const iterRowRef = useRef<HTMLTableRowElement>(null);
  const [iterRowH, setIterRowH] = useState(36);
  useLayoutEffect(() => {
    const el = iterRowRef.current;
    if (!el) return;
    const measure = () => setIterRowH(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      className={
        'inline-block min-w-full overflow-clip rounded-2xl border border-ink-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.08)]' +
        (extending ? ' select-none' : '')
      }
    >
      <table className="border-separate border-spacing-0" style={{ '--iter-row-h': `${iterRowH}px` } as React.CSSProperties}>
        <thead>
          {/* Iteration row */}
          <tr ref={iterRowRef}>
            <th
              rowSpan={2}
              data-chart-corner
              className="sticky left-0 top-0 z-30 w-[128px] min-w-[128px] border-b border-r-2 border-ink-200 border-r-ink-300 bg-ink-50 pl-5 pr-2 py-3 text-left align-bottom text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-500 sm:w-[200px] sm:min-w-[200px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span>Person</span>
                <button
                  type="button"
                  onClick={() => props.addPerson()}
                  data-add-person
                  title="Add person"
                  aria-label="Add person"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-ink-200 bg-white text-[14px] font-semibold leading-none text-ink-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                >
                  <span aria-hidden="true">+</span>
                </button>
              </div>
            </th>
            {iterationRows.map(({ iter, idx, tone, isCollapsed }) => {
              const isCurrent = tone === 'current';
              const isPast = tone === 'past';
              return (
                <th
                  key={iter.id}
                  data-iter-id={iter.id}
                  colSpan={isCollapsed ? 1 : 2}
                  className={
                    'group/iter sticky top-0 z-20 border-b-2 border-r-2 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] ' +
                    (isCurrent
                      ? 'border-amber-500 border-r-amber-400/70 bg-amber-100 text-amber-800'
                      : isPast
                        ? 'border-ink-200 border-r-ink-300 bg-ink-100 text-ink-600'
                        : (idx % 2 === 0
                            ? 'border-ink-200 border-r-ink-300 bg-brand-50 text-brand-700'
                            : 'border-ink-200 border-r-ink-300 bg-indigo-50 text-indigo-700'))
                  }
                >
                  {/* Below sm an iteration is wider than the visible chart, so its label sticks just right of the Person column. */}
                  <div className="sticky left-[136px] flex w-fit max-w-full flex-col items-start gap-0.5 sm:static sm:w-auto sm:items-center">
                  <div className="flex items-center justify-start gap-1.5 sm:justify-center">
                    <button
                      type="button"
                      onClick={() => props.toggleIterationCollapsed(iter.id)}
                      title={isCollapsed ? 'Expand iteration' : 'Collapse iteration'}
                      aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} iteration ${idx + 1}`}
                      aria-expanded={!isCollapsed}
                      className={'inline-flex items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_CONTROL_SIZE}
                    >
                      <Chevron open={!isCollapsed} />
                    </button>
                    <span>Iteration</span>
                    <span
                      className={
                        'rounded px-1 py-px text-[10px] font-medium ' +
                        (isCurrent
                          ? 'bg-white/80 text-amber-700'
                          : isPast ? 'bg-white/70 text-ink-500' : 'bg-white/60 text-ink-500')
                      }
                    >
                      {idx + 1}
                    </span>
                    {isCurrent && (
                      <span
                        className="rounded-full bg-[#b45309] px-1.5 py-px text-[9px] font-bold uppercase tracking-[0.08em] text-[#fff]"
                        title="Today is in this iteration"
                      >
                        Now
                      </span>
                    )}
                    <label
                      className={'relative ml-0.5 inline-flex ' + ITER_CONTROL_SIZE + ' cursor-pointer items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_DATE_FOCUS + ' ' + ITER_REVEAL}
                      title={startDateTitle(iter.startDate)}
                    >
                      <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden>
                        <rect x="2" y="3" width="10" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
                        <path d="M2 6h10" stroke="currentColor" strokeWidth="1.3" />
                        <path d="M5 2v2M9 2v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                      </svg>
                      <IterationStartInput
                        startDate={iter.startDate}
                        onCommit={date => props.setIterationStart(iter.id, date)}
                        label={`Iteration ${idx + 1} start date`}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => props.duplicateIteration(iter.id)}
                      title="Duplicate this iteration (copies its goal, week notes and assignments to a new iteration at the end)"
                      aria-label={`Duplicate iteration ${idx + 1}`}
                      className={'inline-flex ' + ITER_CONTROL_SIZE + ' items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_REVEAL}
                    >
                      <DuplicateIcon />
                    </button>
                    <button
                      onClick={() => removeIteration(iter.id, idx)}
                      data-remove-iteration
                      title="Remove iteration"
                      aria-label={`Remove iteration ${idx + 1}`}
                      className={'ml-0.5 inline-flex ' + ITER_CONTROL_SIZE + ' items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_REVEAL}
                    >
                      <span aria-hidden>×</span>
                    </button>
                  </div>
                  {!isCollapsed && (
                    <IterationGoal
                      iterationNumber={idx + 1}
                      goal={iter.goal}
                      onChange={g => props.setIterationGoal(iter.id, g)}
                      onTextFocus={props.onTextFocus}
                      onTextBlur={props.onTextBlur}
                      className="max-w-full"
                    />
                  )}
                  </div>
                </th>
              );
            })}
            <th rowSpan={2} className="sticky top-0 z-20 w-10 border-b border-ink-200 bg-ink-50 px-2 align-middle">
              <button
                type="button"
                ref={addIterationRef}
                onClick={addIteration}
                title="Add iteration"
                aria-label="Add iteration"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-ink-200 bg-white text-[14px] font-semibold leading-none text-ink-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
              >
                <span aria-hidden="true">+</span>
              </button>
            </th>
            {state.iterations.length === 0 && (
              <th
                rowSpan={2}
                className="sticky top-0 z-20 border-b border-ink-200 bg-ink-50 px-6 py-3 text-left text-[12px] font-normal text-ink-500"
              >
                Click <span className="rounded bg-white px-1.5 py-0.5 font-medium text-ink-700 ring-1 ring-ink-200">+</span> to add 2 weeks.
              </th>
            )}
          </tr>
          {/* Week row */}
          <tr>
            {iterationRows.map(({ iter, tone, isCollapsed, weeks }) => {
              const isCurrent = tone === 'current';
              const isPast = tone === 'past';
              const weekToneClass = isCurrent
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : isPast
                  ? 'border-ink-200 bg-ink-50 text-ink-500'
                  : 'border-ink-200 bg-ink-50/70 text-ink-600';
              if (isCollapsed) {
                return (
                  <th
                    key={`${iter.id}:collapsed`}
                    className={
                      'sticky top-[var(--iter-row-h)] z-20 h-6 min-w-[120px] cursor-pointer border-b border-r-2 border-r-ink-300 px-2 pt-2 align-top text-[10.5px] font-medium tabular-nums ' +
                      weekToneClass
                    }
                    onClick={() => props.toggleIterationCollapsed(iter.id)}
                    title={`Expand iteration (${iterationDateRange(iter)})`}
                  >
                    <span>{iterationDateRange(iter)}</span>
                    <WeekReleases
                      releases={weeks.flatMap(w => props.releasesByWeek[w.id] ?? [])}
                      when={iterationDateRange(iter)}
                      center
                      maxWidth="104px"
                      onEdit={props.onEditProject}
                    />
                  </th>
                );
              }
              return weeks.map((w, weekIdx) => {
                const isIterEnd = weekIdx === weeks.length - 1;
                const isToday = w.id === props.currentWeekId;
                const releases = props.releasesByWeek[w.id];
                return (
                  <th
                    key={w.id}
                    aria-current={isToday ? 'date' : undefined}
                    className={
                      'sticky top-[var(--iter-row-h)] z-20 h-8 min-w-[160px] border-b px-2 pt-2 text-center align-top text-[11px] font-medium tabular-nums ' +
                      weekToneClass +
                      ' border-r ' +
                      (isIterEnd
                        ? (isCurrent ? 'border-r-2 border-r-amber-400/70' : 'border-r-2 border-r-ink-300')
                        : (isCurrent ? 'border-r-amber-200' : 'border-r-ink-200'))
                    }
                  >
                    {isToday && <TodayDot />}
                    {w.label}
                    <WeekReleases releases={releases} when={w.label} center maxWidth="144px" onEdit={props.onEditProject} />
                  </th>
                );
              });
            })}
          </tr>
        </thead>
        <tbody>
          {state.people.map((person, rowIdx) => (
            <tr key={person.id} className="group/row">
              <td
                className={
                  'sticky left-0 z-10 w-[128px] min-w-[128px] border-b-2 border-r-2 border-ink-200 border-r-ink-300 px-1 py-3 sm:px-3 align-middle sm:w-[200px] sm:min-w-[200px] ' +
                  (rowIdx % 2 === 0 ? 'bg-white' : 'bg-ink-50')
                }
              >
                <div className="flex items-center gap-1">
                  <input
                    aria-label="Person name"
                    data-person-id={person.id}
                    value={person.name}
                    title={personLabel(person)}
                    placeholder="Unnamed person"
                    onChange={e => props.renamePerson(person.id, e.target.value)}
                    onPaste={e => pasteNamesInto(e, person.id, props.pastePeople)}
                    onFocus={props.onTextFocus}
                    onBlur={props.onTextBlur}
                    className="w-0 min-w-0 flex-1 text-ellipsis rounded border border-transparent bg-transparent px-1 py-1 text-[13px] sm:px-2 font-medium text-ink-900 outline-none transition placeholder:text-ink-500 hover:bg-white hover:shadow-sm focus:border-ink-300 focus:bg-white focus:ring-2 focus:ring-brand-200"
                  />
                  <div className="-mx-0.5 -my-3 flex flex-col opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100">
                    <button
                      type="button"
                      onClick={e => movePersonKeepingFocus(e, props.movePerson, person.id, -1, rowIdx === 1)}
                      disabled={rowIdx === 0}
                      className={MOVE_PERSON_BUTTON_CLASS}
                      title="Move up"
                      aria-label={`Move ${personLabel(person)} up`}
                    >▲</button>
                    <button
                      type="button"
                      onClick={e => movePersonKeepingFocus(e, props.movePerson, person.id, 1, rowIdx === state.people.length - 2)}
                      disabled={rowIdx === state.people.length - 1}
                      className={MOVE_PERSON_BUTTON_CLASS}
                      title="Move down"
                      aria-label={`Move ${personLabel(person)} down`}
                    >▼</button>
                  </div>
                  <IconButton
                    danger
                    title="Remove person"
                    ariaLabel={`Remove ${personLabel(person)}`}
                    className="opacity-0 group-hover/row:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100"
                    dataAttrs={{ 'data-remove-person': '' }}
                    onClick={e => {
                      focusAfterPersonRemoval(e, rowIdx);
                      props.removePerson(person.id);
                    }}
                  >
                    ×
                  </IconButton>
                </div>
              </td>
              {iterationRows.map(({ iter, tone, isCollapsed, weeks }) => {
                if (isCollapsed) {
                  return (
                    <CollapsedIterationCell
                      key={`${iter.id}:collapsed:${person.id}`}
                      rowAlt={rowIdx % 2 === 1}
                      tone={tone}
                      isIterEnd
                      onExpand={() => props.toggleIterationCollapsed(iter.id)}
                      assignments={summarizeIterationAssignments(personAssignments(assignmentIndex, person.id), person.id, iter.id)}
                      projectsById={projectsById}
                      personName={personLabel(person)}
                      highlightedProjectId={props.highlightedProjectId}
                    />
                  );
                }
                return weeks.map((w, weekIdx) => {
                  const cellAssigns = cellAssignments(assignmentIndex, person.id, w.id);
                  const visibleWeekIdx = visibleWeekIndexById[w.id] ?? -1;
                  const inExtendPreview =
                    !!extending &&
                    extending.personId === person.id &&
                    visibleWeekIdx > extending.fromIdx &&
                    visibleWeekIdx <= extending.toIdx;
                  const extendPreviewProject = inExtendPreview
                    ? lookupProject(projectsById, extending!.projectId)
                    : undefined;
                  return (
                    <Cell
                      key={w.id}
                      rowAlt={rowIdx % 2 === 1}
                      personId={person.id}
                      personName={personLabel(person)}
                      weekId={w.id}
                      weekLabel={w.label}
                      assignments={cellAssigns}
                      projectsById={projectsById}
                      isIterEnd={weekIdx === weeks.length - 1}
                      isCurrentWeek={tone === 'current'}
                      isPastWeek={tone === 'past'}
                      highlightedProjectId={props.highlightedProjectId}
                      extendPreviewProject={extendPreviewProject}
                      extendPreviewMilestone={inExtendPreview ? milestoneOf(extendPreviewProject, extending!.milestoneId) : undefined}
                      onAdd={pid => props.addAssignment(person.id, w.id, pid)}
                      onMove={aid => props.moveAssignment(aid, person.id, w.id)}
                      onRemove={props.removeAssignment}
                      onPick={rect => setPicker({ personId: person.id, weekId: w.id, rect })}
                      onStartExtend={(projectId, milestoneId, pointerId) => startExtend(person.id, projectId, milestoneId, w.id, pointerId)}
                      onSetMilestone={props.setAssignmentMilestone}
                      lanes={runLayout.lanesByPerson[person.id]}
                      slots={runLayout.slots}
                    />
                  );
                });
              })}
            </tr>
          ))}
          <tr className="group/notesrow">
            <td
              className="sticky left-0 z-10 w-[128px] min-w-[128px] border-t-2 border-b border-r-2 border-ink-200 border-r-ink-300 bg-ink-50 px-5 py-2 align-middle text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-500 sm:w-[200px] sm:min-w-[200px]"
            >
              Notes
            </td>
            {iterationRows.map(({ iter, tone, isCollapsed, weeks }) => {
              if (isCollapsed) {
                return (
                  <CollapsedNotesCell
                    key={`${iter.id}:notes-collapsed`}
                    tone={tone}
                    topBorder
                    onExpand={() => props.toggleIterationCollapsed(iter.id)}
                    notes={collectIterationNotes(state.weekNotes, weeks)}
                  />
                );
              }
              return weeks.map((w, weekIdx) => {
                const note = state.weekNotes?.[w.id] ?? '';
                return (
                  <td
                    key={w.id}
                    className={
                      'min-w-[160px] border-t-2 border-b border-r border-ink-200 dark:border-ink-300 p-1 align-top ' +
                      (tone === 'current'
                        ? 'bg-amber-50/40'
                        : tone === 'past' ? 'bg-ink-50/70' : 'bg-white') +
                      (weekIdx === weeks.length - 1 ? ' border-r-2 border-r-ink-300 dark:border-r-ink-400' : '')
                    }
                  >
                    <WeekNoteTextarea
                      value={note}
                      weekLabel={w.label}
                      onChange={text => props.setWeekNote(w.id, text)}
                      title={plainNoteText(note) || 'Add a note for this week'}
                      muted={tone === 'past'}
                      onFocus={props.onTextFocus}
                      onBlur={props.onTextBlur}
                    />
                  </td>
                );
              });
            })}
          </tr>
          {state.people.length === 0 && (
            <tr>
              <td
                colSpan={Math.max(1, 1 + timelineColumnCount)}
                className="px-6 py-10 text-center text-[13px] text-ink-500"
              >
                Click <span className="rounded bg-white px-1.5 py-0.5 font-medium text-ink-700 ring-1 ring-ink-200">+</span> in the header to add a person.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {picker && !pickerCellGone && (
        <ProjectPicker
          rect={picker.rect}
          projects={activeProjects(state.projects)}
          hasDescoped={state.projects.some(p => p.descoped)}
          onPick={(pid, milestoneId) => {
            props.addAssignment(picker.personId, picker.weekId, pid, milestoneId);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}

function CollapsedIterationCell(props: {
  rowAlt: boolean;
  tone: IterationTone;
  isIterEnd?: boolean;
  onExpand: () => void;
  assignments: CollapsedAssignmentSummary[];
  projectsById: Record<ID, Project>;
  personName?: string;
  highlightedProjectId?: ID | null;
}) {
  const bg =
    props.tone === 'current'
      ? (props.rowAlt ? 'bg-amber-50/60 hover:bg-amber-100' : 'bg-amber-50/40 hover:bg-amber-100')
      : props.tone === 'past'
        ? (props.rowAlt ? 'bg-ink-100/70 hover:bg-ink-100' : 'bg-ink-50/80 hover:bg-ink-100')
        : props.rowAlt
          ? 'bg-ink-50/60 hover:bg-brand-50/60'
          : 'bg-ink-50/30 hover:bg-brand-50/60';
  const summary = props.assignments;
  const entries = summary.map(s => {
    const project = lookupProject(props.projectsById, s.projectId);
    const name = project ? assignmentLabel(project) : 'Unknown';
    const milestones = s.milestoneIds
      .map(id => milestoneOf(project, id))
      .filter((m): m is Milestone => !!m)
      .map(milestoneLabel);
    return { label: `${name}${milestones.length ? ` (${milestones.join(', ')})` : ''}`, weeks: s.weeks };
  });
  const tooltipLines = entries.map(e => `${e.label} · ${e.weeks} ${e.weeks === 1 ? 'wk' : 'wks'}`);
  const who = props.personName ? `${props.personName}: ` : '';
  const collapsedWord = who ? 'iteration' : 'Iteration';
  const tooltip =
    summary.length === 0
      ? `${who}${collapsedWord} is collapsed. Click to expand.`
      : `${who}${tooltipLines.join('\n')}\n(Click to expand)`;
  const srText =
    entries.length === 0
      ? `${who}${collapsedWord} collapsed, no assignments`
      : `${who}${collapsedWord} collapsed with ${entries.map(e => `${e.label}, ${e.weeks} ${e.weeks === 1 ? 'week' : 'weeks'}`).join('; ')}`;

  return (
    <td
      className={
        'group/collapsed relative h-7 min-w-[28px] cursor-pointer border-b border-r border-ink-200 dark:border-ink-300 p-0 align-middle transition-colors ' +
        bg +
        (props.isIterEnd ? ' border-r-2 border-r-ink-300 dark:border-r-ink-400' : '')
      }
      onClick={props.onExpand}
      title={tooltip}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            'repeating-linear-gradient(135deg, transparent 0 6px, rgba(15,23,42,0.04) 6px 7px)',
        }}
        aria-hidden
      />
      <div className="relative flex h-full w-full items-center justify-center gap-1 px-2 py-1">
        {summary.length === 0 && (
          <span
            className="inline-block h-1 w-6 rounded-full bg-ink-300/60 transition group-hover/collapsed:bg-ink-400/80"
            aria-hidden
          />
        )}
        {summary.map(s => {
          const project = lookupProject(props.projectsById, s.projectId);
          if (!project) return null;
          const pto = isPto(s.projectId);
          const fr = isFR(s.projectId);
          const unavail = isUnavailable(s.projectId);
          const widthPx = Math.max(10, s.weeks * 14);
          const dimmed = props.highlightedProjectId != null && props.highlightedProjectId !== s.projectId;
          return (
            <span
              key={s.projectId}
              data-dimmed={dimmed || undefined}
              className={
                'inline-block h-2.5 rounded-full transition-opacity ' +
                (dimmed ? 'opacity-25 ' : '') +
                (pto
                  ? 'border border-dashed border-ink-400/70'
                  : fr
                  ? 'border border-amber-400/70'
                  : unavail
                  ? 'border border-ink-400/70'
                  : 'collapsed-pill border border-black/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]')
              }
              data-collapsed-pill={s.projectId}
              style={
                pto || fr || unavail
                  ? {
                      width: `${widthPx}px`,
                      background: pto
                        ? 'repeating-linear-gradient(135deg,var(--pattern-fill-1) 0 4px,var(--color-ink-300) 4px 8px)'
                        : fr
                        ? 'var(--color-amber-100)'
                        : 'var(--color-ink-400)',
                    }
                  : ({
                      width: `${widthPx}px`,
                      ['--cc' as string]: project.color,
                      ['--cc-dark' as string]: darkBgFor(project.color),
                    } as React.CSSProperties)
              }
              aria-hidden
            />
          );
        })}
        <span className="sr-only">{srText}</span>
      </div>
    </td>
  );
}

function TodayDot({ className = 'mr-1.5' }: { className?: string }) {
  return <span className={className + ' inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle'} title="This week" aria-hidden />;
}

// The weeks-as-rows Week column is narrow on phones: keep each date whole and
// allow a break only after the dash of a cross-month label ("Dec 28–" / "Jan 1").
// The today dot tucks into the cell's left padding so a same-month label fits.
function WeekColumnLabel({ label, today }: { label: string; today: boolean }) {
  const dash = label.indexOf('–');
  const head = label.slice(0, dash + 1);
  const tail = label.slice(dash + 1);
  const dot = today && <TodayDot className="-ml-1 mr-1" />;
  if (dash < 0 || !tail.includes(' ')) return <span data-week-label className="whitespace-nowrap">{dot}{label}</span>;
  return (
    <span data-week-label>
      <span className="whitespace-nowrap">{dot}{head}</span>
      <wbr />
      <span className="whitespace-nowrap">{tail}</span>
    </span>
  );
}

const RELEASE_TEXT: Record<TargetStatus, string> = {
  'on-track': 'text-ink-600',
  'at-risk': 'text-amber-700',
  late: 'text-rose-600 dark:text-rose-400',
};

function RocketIcon() {
  return (
    <svg width="10" height="11" viewBox="0 0 14 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-70" aria-hidden>
      <path d="M7 1.5C4.5 3.5 4 6 4 10.5h6C10 6 9.5 3.5 7 1.5Z" />
      <path d="m4 7-2.5 3v3L4 11m6-4 2.5 3v3L10 11M5.5 13 7 15l1.5-2" />
    </svg>
  );
}

/** Marks a milestone ship date, like the ◆ on chart chips; project releases get the rocket. */
function ReleaseIcon({ milestone }: { milestone: boolean }) {
  return milestone
    ? <span className="w-2.5 shrink-0 text-center leading-none opacity-70" aria-hidden>◆</span>
    : <RocketIcon />;
}

/** A week's releases as plain text under its date, like events on a calendar.
 *  Past three, the rest fold into "+N more". */
// Stacked release rows are 16 px tall; on touch screens each gets a 24 px tap target (WCAG 2.5.8).
const RELEASE_TOUCH_HEIGHT = ' [@media(hover:none)]:min-h-6 [@media(any-pointer:coarse)]:min-h-6';

function WeekReleases({ releases, when, center, maxWidth, onEdit }: {
  releases: ScheduledRelease[] | undefined;
  /** The dates shown in the header above, so each week's list, button and popover can be told apart. */
  when: string;
  center?: boolean;
  /** The cell's designed content width. Without it, auto table layout widens the cell to a long name instead of truncating it. */
  maxWidth: string;
  onEdit: (id: ID) => void;
}) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  if (!releases?.length) return null;
  const shown = releases.length > 3 ? releases.slice(0, 2) : releases;
  const hidden = releases.length - shown.length;
  const name = `Releases, ${when}`;
  return (
    <ul aria-label={name} style={{ maxWidth }} className={'mt-0.5 flex min-w-0 flex-col pb-1 ' + (center ? 'mx-auto items-center' : 'items-start')}>
      {shown.map(r => {
        const d = describeRelease(r);
        const status = r.forecast?.status;
        return (
          <li key={r.key} className="flex max-w-full min-w-0">
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onEdit(r.project.id); }}
              aria-label={d.label}
              title={d.tooltip}
              className={
                'flex min-w-0 items-center gap-1 text-[10.5px] font-normal normal-case leading-4 tracking-normal hover:underline focus-visible:underline focus-visible:outline-none' + RELEASE_TOUCH_HEIGHT + ' ' +
                (status ? RELEASE_TEXT[status] : 'text-ink-600')
              }
            >
              <ReleaseIcon milestone={!!r.milestone} />
              <span className="min-w-0 truncate">{d.text}</span>
              {status === 'late' && d.finish && <span className="shrink-0 tabular-nums">→ {d.finish}</span>}
            </button>
          </li>
        );
      })}
      {shown.length < releases.length && (
        <li>
          <button
            ref={moreRef}
            type="button"
            onClick={e => { e.stopPropagation(); setRect(rect ? null : e.currentTarget.getBoundingClientRect()); }}
            aria-expanded={!!rect}
            aria-haspopup="dialog"
            aria-label={`${hidden} more ${hidden === 1 ? 'release' : 'releases'}, ${when}`}
            className={'text-[10.5px] font-normal normal-case leading-4 tracking-normal text-ink-500 hover:text-ink-800 hover:underline' + RELEASE_TOUCH_HEIGHT}
          >
            +{hidden} more
          </button>
          {rect && (
            <ReleasesPopover
              rect={rect}
              trigger={moreRef}
              releases={releases}
              name={name}
              onEdit={id => { moreRef.current?.focus({ preventScroll: true }); setRect(null); onEdit(id); }}
              onClose={refocus => { setRect(null); if (refocus) moreRef.current?.focus({ preventScroll: true }); }}
            />
          )}
        </li>
      )}
    </ul>
  );
}

function ReleasesPopover(props: {
  rect: DOMRect;
  trigger: React.RefObject<HTMLElement | null>;
  releases: ScheduledRelease[];
  name: string;
  onEdit: (id: ID) => void;
  /** `refocus` is true when focus should return to the trigger. */
  onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { onClose, trigger } = props;
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setHeight(el.offsetHeight);
    el.querySelector('button')?.focus({ preventScroll: true });
  }, [props.rect]);
  // A scroll moves the trigger away; hand focus back to it if it was in the list.
  useCloseOnScroll(ref, () => onClose(!!ref.current?.contains(document.activeElement)));
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || trigger.current?.contains(t)) return;
      onClose(false);
    };
    const onKey = (e: KeyboardEvent) => { if (isPlainEscape(e)) onClose(true); };
    // Keyboard focus moving elsewhere closes the popover and stays where it went.
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || trigger.current?.contains(t)) return;
      onClose(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [onClose, trigger]);
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  // Before the first measurement, size to the viewport so the measured height is the one placePopover would allow.
  const { top, left, width, maxHeight } = placePopover(
    props.rect, { width: 280, height: height ?? viewport.height }, viewport, 6, -8,
  );
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={props.name}
      onClick={e => e.stopPropagation()}
      className="anim-pop-in fixed z-50 flex flex-col gap-0.5 overflow-y-auto rounded-xl border border-ink-200 bg-white p-1.5 shadow-2xl"
      style={{ top, left, width, maxHeight }}
    >
      {props.releases.map(r => {
        const d = describeRelease(r);
        return (
          <button
            key={r.key}
            type="button"
            onClick={() => props.onEdit(r.project.id)}
            title={d.tooltip}
            className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition hover:bg-ink-100 focus-visible:bg-ink-100 focus-visible:outline-none"
          >
            <span className={'mt-0.5 ' + (r.forecast ? RELEASE_TEXT[r.forecast.status] : 'text-ink-600')}><ReleaseIcon milestone={!!r.milestone} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium text-ink-800">{d.text}</span>
              <span className="block text-[11px] text-ink-500">
                {d.date}{d.forecastText ? ` · ${d.forecastText}` : ''}
              </span>
            </span>
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

function CollapsedNotesCell(props: {
  tone: IterationTone;
  topBorder?: boolean;
  onExpand: () => void;
  notes: string[];
}) {
  const bg =
    props.tone === 'current'
      ? 'bg-amber-50/40 hover:bg-amber-100'
      : props.tone === 'past'
        ? 'bg-ink-50/70 hover:bg-ink-100'
        : 'bg-ink-50/30 hover:bg-brand-50/60';
  const hasNotes = props.notes.length > 0;
  const plainNotes = props.notes.map(plainNoteText);
  const preview = hasNotes ? plainNotes.join(' · ') : '';
  const tooltip = hasNotes
    ? `${plainNotes.join('\n— — —\n')}\n\n(Click to expand)`
    : 'Iteration notes are collapsed. Click to expand.';

  return (
    <td
      className={
        'group/collapsed relative h-7 min-w-[28px] cursor-pointer border-b border-r-2 border-r-ink-300 dark:border-r-ink-400 border-ink-200 dark:border-ink-300 p-0 align-middle transition-colors ' +
        bg +
        (props.topBorder ? ' border-t-2' : '')
      }
      onClick={props.onExpand}
      title={tooltip}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            'repeating-linear-gradient(135deg, transparent 0 6px, rgba(15,23,42,0.04) 6px 7px)',
        }}
        aria-hidden
      />
      <div className="relative flex h-full w-full items-center gap-1.5 px-2.5">
        {hasNotes ? (
          <>
            <svg width="10" height="10" viewBox="0 0 12 12" className="shrink-0 text-ink-400" aria-hidden>
              <path
                d="M2 2.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-7Z"
                stroke="currentColor"
                strokeWidth="1"
                fill="none"
              />
              <path d="M3.5 4.5h5M3.5 6h5M3.5 7.5h3" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
            </svg>
            <span className="min-w-0 flex-1 truncate text-[11px] leading-tight text-ink-500">
              {preview}
            </span>
          </>
        ) : (
          <span
            className="inline-block h-1 w-6 rounded-full bg-ink-300/60 transition group-hover/collapsed:bg-ink-400/80"
            aria-hidden
          />
        )}
      </div>
    </td>
  );
}

function WeekNoteTextarea(props: {
  value: string;
  weekLabel: string;
  onChange: (text: string) => void;
  title?: string;
  compact?: boolean;
  muted?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const refocusButton = useRef(false);
  const contentId = useId();
  const name = `Note for week of ${props.weekLabel}`;

  const minH = props.compact ? 48 : 64;

  const autoGrow = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, minH)}px`;
  }, [minH]);

  useEffect(() => {
    if (editing) autoGrow();
  }, [editing, props.value, autoGrow]);

  useEffect(() => {
    if (!editing && refocusButton.current) {
      refocusButton.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  if (editing) {
    return (
      <textarea
        ref={ref}
        autoFocus
        value={props.value}
        onChange={e => props.onChange(e.target.value)}
        onInput={autoGrow}
        onFocus={props.onFocus}
        onBlur={() => {
          setEditing(false);
          props.onBlur?.();
        }}
        onKeyDown={e => {
          if (!isPlainEscape(e)) return;
          e.preventDefault();
          e.stopPropagation();
          refocusButton.current = true;
          e.currentTarget.blur();
        }}
        placeholder="Notes… (supports markdown)"
        title={props.title}
        aria-label={name}
        rows={1}
        className={
          'block w-full resize-none rounded-lg border border-brand-300 bg-white px-2.5 py-2 font-mono text-[12px] leading-relaxed outline-none ring-2 ring-brand-200 transition placeholder:text-ink-500 ' +
          (props.muted ? 'text-ink-500' : 'text-ink-700')
        }
        style={{ overflow: 'hidden' }}
      />
    );
  }

  const hasValue = props.value.trim().length > 0;
  // The edit button sits under the note's text rather than wrapping it, so the note's links stay
  // links of their own (a button's children are presentational to screen readers). The text lets
  // clicks fall through to the button; only its links take the pointer.
  return (
    <div
      style={{ minHeight: minH }}
      className={
        'group/note relative block w-full break-words px-2.5 py-2 text-[13px] leading-relaxed ' +
        (props.muted ? 'text-ink-500' : 'text-ink-700')
      }
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setEditing(true)}
        title={props.title}
        aria-label={name}
        aria-describedby={hasValue ? contentId : undefined}
        className="absolute inset-0 block w-full cursor-text rounded-lg border border-transparent transition group-hover/note:border-ink-200 group-hover/note:bg-white group-hover/note:shadow-sm"
      />
      {hasValue ? (
        <div id={contentId} className="pointer-events-none relative [&_a]:pointer-events-auto">
          <MarkdownText text={props.value} />
        </div>
      ) : (
        <span aria-hidden="true" className="pointer-events-none relative text-ink-500 opacity-0 transition group-hover/note:opacity-100 group-has-[button:focus-visible]/note:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100">Notes…</span>
      )}
    </div>
  );
}

/* ---- tiny inline markdown renderer (no deps) ---- */

const linkClass =
  'text-brand-600 dark:text-brand-300 underline decoration-brand-300 underline-offset-2 hover:text-brand-700 hover:decoration-brand-500';

function MarkdownText({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let bullets: string[] | null = null;
  let nodeKey = 0;

  const flushBullets = () => {
    if (bullets && bullets.length) {
      blocks.push(
        <ul key={`ul-${nodeKey++}`} className="ml-4 list-disc space-y-0.5">
          {bullets.map((b, i) => (
            <li key={i}>{renderInline(b)}</li>
          ))}
        </ul>,
      );
    }
    bullets = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = /^\s*[-*]\s+(.*)$/.exec(line);
    if (m) {
      if (!bullets) bullets = [];
      bullets.push(m[1]);
      continue;
    }
    flushBullets();
    if (line.trim() === '') {
      blocks.push(<div key={`gap-${nodeKey++}`} className="h-2" />);
    } else {
      blocks.push(<div key={`l-${nodeKey++}`}>{renderInline(line)}</div>);
    }
  }
  flushBullets();
  return <>{blocks}</>;
}

type InlineMatch = { start: number; end: number; node: React.ReactNode };
type InlineOpts = { noLinks?: boolean };
type FindInline = (s: string, opts: InlineOpts) => InlineMatch | null;
type InlineFinder = FindInline & { link?: true };

// Link finders are marked so a Markdown link's label can skip them: an <a> inside an <a> is invalid HTML.
const linkFinder = (find: FindInline): InlineFinder => Object.assign(find, { link: true as const });

const INLINE_FINDERS: InlineFinder[] = [
  s => {
    const m = /`([^`\n]+)`/.exec(s);
    if (!m) return null;
    return {
      start: m.index,
      end: m.index + m[0].length,
      node: <code className="rounded bg-ink-100 px-1 py-px font-mono text-[12px] text-ink-700">{m[1]}</code>,
    };
  },
  linkFinder(s => {
    const m = findMarkdownLink(s);
    if (!m) return null;
    return {
      start: m.start,
      end: m.end,
      node: (
        <a
          href={m.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={e => e.stopPropagation()}
          className={linkClass}
        >
          {renderInline(m.label, { noLinks: true })}
        </a>
      ),
    };
  }),
  (s, opts) => {
    const m = /\*\*([^*\n]+?)\*\*/.exec(s);
    if (!m) return null;
    return {
      start: m.index,
      end: m.index + m[0].length,
      node: <strong className="font-semibold">{renderInline(m[1], opts)}</strong>,
    };
  },
  (s, opts) => {
    const m = /(?<!\*)\*([^*\n]+?)\*(?!\*)/.exec(s);
    if (!m) return null;
    return {
      start: m.index,
      end: m.index + m[0].length,
      node: <em>{renderInline(m[1], opts)}</em>,
    };
  },
  (s, opts) => {
    const m = /~~([^~\n]+?)~~/.exec(s);
    if (!m) return null;
    return {
      start: m.index,
      end: m.index + m[0].length,
      node: <span className="line-through opacity-70">{renderInline(m[1], opts)}</span>,
    };
  },
  linkFinder(s => {
    const m = findBareUrl(s);
    if (!m) return null;
    return {
      start: m.start,
      end: m.end,
      node: (
        <a
          href={m.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={e => e.stopPropagation()}
          className={linkClass}
        >
          {m.label}
        </a>
      ),
    };
  }),
];

function renderInline(text: string, opts: InlineOpts = {}): React.ReactNode[] {
  if (!text) return [];
  let first: InlineMatch | null = null;
  for (const find of INLINE_FINDERS) {
    if (opts.noLinks && find.link) continue;
    const m = find(text, opts);
    if (m && (!first || m.start < first.start)) first = m;
  }
  if (!first) return [text];
  const parts: React.ReactNode[] = [];
  if (first.start > 0) parts.push(text.slice(0, first.start));
  parts.push(<React.Fragment key={`m-${first.start}`}>{first.node}</React.Fragment>);
  if (first.end < text.length) {
    const tail = renderInline(text.slice(first.end), opts);
    for (let i = 0; i < tail.length; i++) {
      const item = tail[i];
      parts.push(
        typeof item === 'string'
          ? item
          : <React.Fragment key={`t-${first.end}-${i}`}>{item}</React.Fragment>,
      );
    }
  }
  return parts;
}

/* ============================================================ */
/* ChartTransposed — weeks as rows, people as columns           */
/* ============================================================ */

function ChartTransposed(props: {
  state: State;
  allWeeks: WeekInfo[];
  projectsById: Record<ID, Project>;
  releasesByWeek: Record<string, ScheduledRelease[]>;
  onEditProject: (id: ID) => void;
  collapsedIterationIds: Set<ID>;
  currentIterationId: ID | null;
  currentWeekId: string | null;
  iterationToneById: Record<ID, IterationTone>;
  highlightedProjectId: ID | null;
  toggleIterationCollapsed: (id: ID) => void;
  renamePerson: (id: ID, name: string) => void;
  movePerson: (id: ID, dir: -1 | 1) => void;
  removePerson: (id: ID) => void;
  addPerson: (name?: string) => void;
  pastePeople: (id: ID, name: string, more: string[]) => void;
  addIteration: () => void;
  removeIteration: (id: ID) => void;
  setIterationStart: (id: ID, isoDate: string) => void;
  setIterationGoal: (id: ID, goal: string) => void;
  duplicateIteration: (id: ID) => void;
  addAssignment: (personId: ID, weekId: string, projectId: ID, milestoneId?: ID) => void;
  addAssignments: (personId: ID, weekIds: string[], projectId: ID, milestoneId?: ID) => void;
  moveAssignment: (assignmentId: ID, personId: ID, weekId: string) => void;
  setAssignmentMilestone: (assignmentId: ID, milestoneId: ID | undefined) => void;
  removeAssignment: (id: ID) => void;
  setWeekNote: (weekId: string, text: string) => void;
  onTextFocus: () => void;
  onTextBlur: () => void;
}) {
  const { state, allWeeks, projectsById } = props;
  const focusAfterPersonRemoval = usePersonRemovalFocus(state.people.length);
  const assignmentIndex = useMemo(() => indexAssignments(state.assignments), [state.assignments]);
  const { addIterationRef, removeIteration, addIteration } = useIterationRemovalFocus(state.iterations.length, props.removeIteration, props.addIteration);
  // Collapsed and expanded iterations render different header trees, so the
  // chevron remounts on toggle; move focus to the new one, as `Chart` keeps it.
  const refocusIterationToggle = useRef<ID | null>(null);
  const toggleIterationFromButton = (id: ID, e: React.MouseEvent<HTMLButtonElement>) => {
    if (document.activeElement === e.currentTarget) refocusIterationToggle.current = id;
    props.toggleIterationCollapsed(id);
  };
  useLayoutEffect(() => {
    const id = refocusIterationToggle.current;
    if (id === null) return;
    refocusIterationToggle.current = null;
    document.querySelector<HTMLButtonElement>(`[data-iter-id="${CSS.escape(id)}"] [data-iter-toggle]`)?.focus();
  });
  const [picker, setPicker] = useState<{ personId: ID; weekId: string; rect: DOMRect } | null>(null);
  const pickerCellGone = !!picker && !isChartCell(state, picker.personId, picker.weekId);
  useEffect(() => {
    if (pickerCellGone) setPicker(null);
  }, [pickerCellGone]);
  const iterationRows = useMemo(
    () => state.iterations.map((iter, idx) => ({
      iter,
      idx,
      tone: props.iterationToneById[iter.id] ?? 'future',
      isCollapsed: props.collapsedIterationIds.has(iter.id),
      weeks: allWeeks.filter(w => w.iterationId === iter.id),
    })),
    [allWeeks, props.collapsedIterationIds, props.iterationToneById, state.iterations],
  );
  const visibleWeeks = useMemo(
    () => iterationRows.flatMap(row => row.isCollapsed ? [] : row.weeks),
    [iterationRows],
  );
  const visibleWeekIndexById = useMemo(() => {
    const indexById: Record<string, number> = {};
    visibleWeeks.forEach((week, idx) => {
      indexById[week.id] = idx;
    });
    return indexById;
  }, [visibleWeeks]);
  const runLayout = useRunLayout(state.assignments, iterationRows, projectsById);
  const [extending, setExtending] = useState<null | {
    personId: ID;
    projectId: ID;
    milestoneId?: ID;
    fromIdx: number;
    toIdx: number;
  }>(null);

  const startExtend = (personId: ID, projectId: ID, milestoneId: ID | undefined, weekId: string, pointerId: number) => {
    const fromIdx = visibleWeeks.findIndex(w => w.id === weekId);
    if (fromIdx === -1) return;
    setExtending({ personId, projectId, milestoneId, fromIdx, toIdx: fromIdx });
    let toIdx = fromIdx;
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest(
        '[data-cell="1"]',
      ) as HTMLElement | null;
      if (!el) return;
      if (el.dataset.pid !== personId) return;
      const idx = visibleWeeks.findIndex(w => w.id === el.dataset.wid);
      if (idx < fromIdx) return;
      toIdx = idx;
      setExtending(prev => (prev && prev.toIdx !== idx ? { ...prev, toIdx: idx } : prev));
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setExtending(null);
      // A cancelled pointer (e.g. the browser took over the touch) adds nothing.
      if (e.type === 'pointercancel') return;
      const weekIds = visibleWeeks.slice(fromIdx + 1, toIdx + 1).map(w => w.id);
      if (weekIds.length > 0) props.addAssignments(personId, weekIds, projectId, milestoneId);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Sticky column widths
  const ITER_W = 'var(--iteration-column-width)';
  const WEEK_W = 'var(--week-column-width)';
  // The week cell's width minus its px-2 padding.
  const WEEK_RELEASES_W = 'calc(var(--week-column-width) - 1rem)';

  return (
    <div
      className={
        'inline-block min-w-full overflow-clip rounded-2xl border border-ink-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.08)] [--iteration-column-width:92px] [--week-column-width:80px] sm:[--iteration-column-width:140px] sm:[--week-column-width:96px]' +
        (Object.values(props.releasesByWeek).some(r => r.length > 0) ? ' sm:[--week-column-width:150px]' : '') +
        (extending ? ' select-none' : '')
      }
    >
      <table className="w-full border-separate border-spacing-0">
        <thead>
          <tr>
            {/* corner: iteration col */}
            <th
              data-chart-corner
              style={{ left: 0, width: ITER_W, minWidth: ITER_W }}
              className="sticky top-0 z-30 h-9 border-b border-r border-ink-200 bg-ink-50 px-2 py-2 text-left align-middle text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-500"
            >
              Iteration
            </th>
            {/* corner: week col */}
            <th
              style={{ left: ITER_W, width: WEEK_W, minWidth: WEEK_W }}
              className="sticky top-0 z-30 h-9 border-b border-r border-ink-200 bg-ink-50 px-2 py-2 text-left align-middle text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-500"
            >
              Week
            </th>
            {state.people.map((person, colIdx) => (
              <th
                key={person.id}
                className="group/col sticky top-0 z-20 h-9 min-w-[164px] border-b border-r border-ink-200 bg-ink-50 px-2 py-1 text-left align-middle"
              >
                <div className="flex items-center gap-1">
                  <input
                    aria-label="Person name"
                    data-person-id={person.id}
                    value={person.name}
                    title={personLabel(person)}
                    placeholder="Unnamed person"
                    onChange={e => props.renamePerson(person.id, e.target.value)}
                    onPaste={e => pasteNamesInto(e, person.id, props.pastePeople)}
                    onFocus={props.onTextFocus}
                    onBlur={props.onTextBlur}
                    className="min-w-0 flex-1 text-ellipsis rounded border border-transparent bg-transparent px-2 py-1 text-[12.5px] font-semibold text-ink-900 outline-none transition placeholder:text-ink-500 hover:bg-white hover:shadow-sm focus:border-ink-300 focus:bg-white focus:ring-2 focus:ring-brand-200"
                  />
                  <div className="flex opacity-0 group-hover/col:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100">
                    <button
                      type="button"
                      onClick={e => movePersonKeepingFocus(e, props.movePerson, person.id, -1, colIdx === 1)}
                      disabled={colIdx === 0}
                      className={MOVE_PERSON_BUTTON_CLASS}
                      title="Move left"
                      aria-label={`Move ${personLabel(person)} left`}
                    >◀</button>
                    <button
                      type="button"
                      onClick={e => movePersonKeepingFocus(e, props.movePerson, person.id, 1, colIdx === state.people.length - 2)}
                      disabled={colIdx === state.people.length - 1}
                      className={MOVE_PERSON_BUTTON_CLASS}
                      title="Move right"
                      aria-label={`Move ${personLabel(person)} right`}
                    >▶</button>
                  </div>
                  <IconButton
                    danger
                    title="Remove person"
                    ariaLabel={`Remove ${personLabel(person)}`}
                    className="opacity-0 group-hover/col:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100"
                    dataAttrs={{ 'data-remove-person': '' }}
                    onClick={e => {
                      focusAfterPersonRemoval(e, colIdx);
                      props.removePerson(person.id);
                    }}
                  >
                    ×
                  </IconButton>
                </div>
              </th>
            ))}
            {/* + Person */}
            <th className="sticky top-0 z-20 h-9 w-10 border-b border-r border-ink-200 bg-ink-50 px-1 align-middle">
              <button
                type="button"
                onClick={() => props.addPerson()}
                data-add-person
                title="Add person"
                aria-label="Add person"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-ink-200 bg-white text-[14px] font-semibold leading-none text-ink-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
              >
                <span aria-hidden="true">+</span>
              </button>
            </th>
            {/* Notes col */}
            <th className="sticky top-0 z-20 h-9 w-[220px] min-w-[180px] border-b border-ink-200 bg-ink-50 px-3 align-middle text-left text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-500">
              Notes
            </th>
          </tr>
        </thead>
        <tbody>
          {(state.people.length === 0 || state.iterations.length === 0) && (
            <tr>
              <td
                colSpan={4 + state.people.length}
                data-sticky-hint={state.iterations.length > 0 ? '' : undefined}
                className={
                  state.iterations.length > 0
                    ? 'sticky top-9 z-[15] border-b border-ink-200 bg-white px-6 py-4 text-center text-[13px] text-ink-500'
                    : 'px-6 py-10 text-center text-[13px] text-ink-500'
                }
              >
                {state.people.length === 0 && (
                  <div>
                    Click <span className="rounded bg-white px-1.5 py-0.5 font-medium text-ink-700 ring-1 ring-ink-200">+</span> in the header to add a person.
                  </div>
                )}
                {state.iterations.length === 0 && (
                  <div className={state.people.length === 0 ? 'mt-2' : undefined}>
                    Click <span className="rounded bg-white px-1.5 py-0.5 font-medium text-ink-700 ring-1 ring-ink-200">+</span> to add 2 weeks.
                  </div>
                )}
              </td>
            </tr>
          )}
          {iterationRows.map(({ iter, idx: iterIdx, tone, isCollapsed, weeks }) => {
            const isCurrent = tone === 'current';
            const isPast = tone === 'past';
            const iterBg = isCurrent
              ? 'bg-amber-100 text-amber-800'
              : isPast
                ? 'bg-ink-100 text-ink-600'
                : (iterIdx % 2 === 0 ? 'bg-brand-50 text-brand-700' : 'bg-indigo-50 text-indigo-700');
            const weekBg = isCurrent
              ? 'bg-amber-50 text-amber-800'
              : isPast
                ? 'bg-ink-50 text-ink-500'
                : 'bg-[color-mix(in_srgb,var(--color-ink-50)_70%,var(--color-white))] text-ink-600';
            const iterationControls = (
              <div className="flex flex-col items-start gap-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={e => toggleIterationFromButton(iter.id, e)}
                    data-iter-toggle
                    title={isCollapsed ? 'Expand iteration' : 'Collapse iteration'}
                    aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} iteration ${iterIdx + 1}`}
                    aria-expanded={!isCollapsed}
                    className={'inline-flex items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_CONTROL_SIZE}
                  >
                    <Chevron open={!isCollapsed} />
                  </button>
                  <span className="shrink-0 whitespace-nowrap">Iter {iterIdx + 1}</span>
                  {isCurrent && (
                    <span
                      className="rounded-full bg-[#b45309] px-1.5 py-px text-[8px] font-bold uppercase tracking-[0.08em] text-[#fff]"
                      title="Today is in this iteration"
                    >
                      Now
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-0.5">
                  <label
                    className={'relative inline-flex ' + ITER_CONTROL_SIZE + ' cursor-pointer items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_DATE_FOCUS + ' ' + ITER_REVEAL}
                    title={startDateTitle(iter.startDate)}
                  >
                    <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden>
                      <rect x="2" y="3" width="10" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
                      <path d="M2 6h10" stroke="currentColor" strokeWidth="1.3" />
                      <path d="M5 2v2M9 2v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                    </svg>
                    <IterationStartInput
                      startDate={iter.startDate}
                      onCommit={date => props.setIterationStart(iter.id, date)}
                      label={`Iteration ${iterIdx + 1} start date`}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => props.duplicateIteration(iter.id)}
                    title="Duplicate this iteration (copies its goal, week notes and assignments to a new iteration at the end)"
                    aria-label={`Duplicate iteration ${iterIdx + 1}`}
                    className={'inline-flex ' + ITER_CONTROL_SIZE + ' items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_REVEAL}
                  >
                    <DuplicateIcon />
                  </button>
                  <button
                    onClick={() => removeIteration(iter.id, iterIdx)}
                    data-remove-iteration
                    title="Remove iteration"
                    aria-label={`Remove iteration ${iterIdx + 1}`}
                    className={'inline-flex ' + ITER_CONTROL_SIZE + ' items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_REVEAL}
                  >
                    <span aria-hidden>×</span>
                  </button>
                </div>
                {!isCollapsed && (
                  <IterationGoal
                    iterationNumber={iterIdx + 1}
                    goal={iter.goal}
                    onChange={g => props.setIterationGoal(iter.id, g)}
                    onTextFocus={props.onTextFocus}
                    onTextBlur={props.onTextBlur}
                    className="max-w-[124px]"
                  />
                )}
              </div>
            );
            const compactIterationControls = (
              <div className="flex items-center gap-1 [@media(hover:none)]:flex-wrap [@media(any-pointer:coarse)]:flex-wrap">
                <button
                  type="button"
                  onClick={e => toggleIterationFromButton(iter.id, e)}
                  data-iter-toggle
                  title={isCollapsed ? 'Expand iteration' : 'Collapse iteration'}
                  aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} iteration ${iterIdx + 1}`}
                  aria-expanded={!isCollapsed}
                  className={'inline-flex items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_CONTROL_SIZE}
                >
                  <Chevron open={!isCollapsed} />
                </button>
                <span className="shrink-0 whitespace-nowrap">Iter {iterIdx + 1}</span>
                {isCurrent && (
                  <span
                    className="rounded-full bg-[#b45309] px-1.5 py-px text-[8px] font-bold uppercase tracking-[0.08em] text-[#fff]"
                    title="Today is in this iteration"
                  >
                    Now
                  </span>
                )}
                <label
                  className={'relative ml-0.5 inline-flex ' + ITER_CONTROL_SIZE + ' cursor-pointer items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_DATE_FOCUS + ' ' + ITER_REVEAL}
                  title={startDateTitle(iter.startDate)}
                >
                  <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden>
                    <rect x="2" y="3" width="10" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
                    <path d="M2 6h10" stroke="currentColor" strokeWidth="1.3" />
                    <path d="M5 2v2M9 2v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                  <IterationStartInput
                    startDate={iter.startDate}
                    onCommit={date => props.setIterationStart(iter.id, date)}
                    label={`Iteration ${iterIdx + 1} start date`}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => props.duplicateIteration(iter.id)}
                  title="Duplicate this iteration (copies its goal, week notes and assignments to a new iteration at the end)"
                  aria-label={`Duplicate iteration ${iterIdx + 1}`}
                  className={'inline-flex ' + ITER_CONTROL_SIZE + ' items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_REVEAL}
                >
                  <DuplicateIcon />
                </button>
                <button
                  onClick={() => removeIteration(iter.id, iterIdx)}
                  data-remove-iteration
                  title="Remove iteration"
                  aria-label={`Remove iteration ${iterIdx + 1}`}
                  className={'inline-flex ' + ITER_CONTROL_SIZE + ' items-center justify-center rounded text-current transition hover:bg-white/50 ' + ITER_REVEAL}
                >
                  <span aria-hidden>×</span>
                </button>
              </div>
            );

            if (isCollapsed) {
              return (
                <tr key={`${iter.id}:collapsed`} className="group/row">
                  <td
                    data-iter-id={iter.id}
                    style={{ left: 0, width: ITER_W, minWidth: ITER_W }}
                    className={
                      'group/iter sticky z-10 border-b border-r border-ink-200 px-2 py-1 align-middle text-[11px] font-semibold uppercase tracking-[0.06em] ' +
                      iterBg
                    }
                  >
                    {compactIterationControls}
                  </td>
                  <td
                    style={{ left: ITER_W, width: WEEK_W, minWidth: WEEK_W }}
                    className={
                      'sticky z-10 h-7 cursor-pointer border-b border-r border-ink-200 px-2 py-1 align-middle text-[10.5px] font-medium tabular-nums ' +
                      weekBg
                    }
                    onClick={() => props.toggleIterationCollapsed(iter.id)}
                    title={`Expand iteration (${iterationDateRange(iter)})`}
                  >
                    <span>{iterationDateRange(iter)}</span>
                    <WeekReleases
                      releases={weeks.flatMap(w => props.releasesByWeek[w.id] ?? [])}
                      when={iterationDateRange(iter)}
                      maxWidth={WEEK_RELEASES_W}
                      onEdit={props.onEditProject}
                    />
                  </td>
                  {state.people.map((person, colIdx) => (
                    <CollapsedIterationCell
                      key={person.id}
                      rowAlt={colIdx % 2 === 1}
                      tone={tone}
                      onExpand={() => props.toggleIterationCollapsed(iter.id)}
                      assignments={summarizeIterationAssignments(personAssignments(assignmentIndex, person.id), person.id, iter.id)}
                      projectsById={projectsById}
                      personName={personLabel(person)}
                      highlightedProjectId={props.highlightedProjectId}
                    />
                  ))}
                  <td className={'border-b border-r border-ink-200 dark:border-ink-300 ' + (isCurrent ? 'bg-amber-50/40' : isPast ? 'bg-ink-50/70' : '')}></td>
                  <CollapsedNotesCell
                    tone={tone}
                    onExpand={() => props.toggleIterationCollapsed(iter.id)}
                    notes={collectIterationNotes(state.weekNotes, weeks)}
                  />
                </tr>
              );
            }

            return weeks.map((w, weekIdx) => {
              const visibleWeekIdx = visibleWeekIndexById[w.id] ?? -1;
              return (
                <tr key={w.id} className="group/row">
                  {weekIdx === 0 && (
                    <td
                      data-iter-id={iter.id}
                      rowSpan={weeks.length}
                      style={{ left: 0, width: ITER_W, minWidth: ITER_W }}
                      className={
                        'group/iter sticky z-10 border-b border-r border-ink-200 px-2 py-2 align-top text-[11px] font-semibold uppercase tracking-[0.06em] ' +
                        iterBg
                      }
                    >
                      {iterationControls}
                    </td>
                  )}
                  <td
                    style={{ left: ITER_W, width: WEEK_W, minWidth: WEEK_W }}
                    aria-current={w.id === props.currentWeekId ? 'date' : undefined}
                    className={
                      'sticky z-10 border-b border-r border-ink-200 px-2 py-2 align-top text-[11px] font-medium tabular-nums ' +
                      weekBg
                    }
                  >
                    <WeekColumnLabel label={w.label} today={w.id === props.currentWeekId} />
                    <WeekReleases releases={props.releasesByWeek[w.id]} when={w.label} maxWidth={WEEK_RELEASES_W} onEdit={props.onEditProject} />
                  </td>
                  {state.people.map((person, colIdx) => {
                    const cellAssigns = cellAssignments(assignmentIndex, person.id, w.id);
                    const inExtendPreview =
                      !!extending &&
                      extending.personId === person.id &&
                      visibleWeekIdx > extending.fromIdx &&
                      visibleWeekIdx <= extending.toIdx;
                    const extendPreviewProject = inExtendPreview
                      ? lookupProject(projectsById, extending!.projectId)
                      : undefined;
                    return (
                      <Cell
                        key={person.id}
                        rowAlt={colIdx % 2 === 1}
                        personId={person.id}
                        personName={personLabel(person)}
                        weekId={w.id}
                        weekLabel={w.label}
                        assignments={cellAssigns}
                        projectsById={projectsById}
                        isIterEnd={false}
                        isCurrentWeek={isCurrent}
                        isPastWeek={isPast}
                        highlightedProjectId={props.highlightedProjectId}
                        extendPreviewProject={extendPreviewProject}
                        extendPreviewMilestone={inExtendPreview ? milestoneOf(extendPreviewProject, extending!.milestoneId) : undefined}
                        onAdd={pid => props.addAssignment(person.id, w.id, pid)}
                        onMove={aid => props.moveAssignment(aid, person.id, w.id)}
                        onRemove={props.removeAssignment}
                        onPick={rect => setPicker({ personId: person.id, weekId: w.id, rect })}
                        onStartExtend={(projectId, milestoneId, pointerId) => startExtend(person.id, projectId, milestoneId, w.id, pointerId)}
                        onSetMilestone={props.setAssignmentMilestone}
                        lanes={runLayout.lanesByPerson[person.id]}
                        slots={runLayout.slots}
                        vertical
                      />
                    );
                  })}
                  {/* + Person spacer cell to match header */}
                  <td className={'border-b border-r border-ink-200 dark:border-ink-300 ' + (isCurrent ? 'bg-amber-50/40' : isPast ? 'bg-ink-50/70' : '')}></td>
                  {/* Notes col */}
                  <td
                    className={
                      'border-b border-l border-ink-200 dark:border-ink-300 p-1 align-top ' +
                      (isCurrent ? 'bg-amber-50/40' : isPast ? 'bg-ink-50/70' : 'bg-white')
                    }
                  >
                    <WeekNoteTextarea
                      value={state.weekNotes?.[w.id] ?? ''}
                      weekLabel={w.label}
                      onChange={text => props.setWeekNote(w.id, text)}
                      title={plainNoteText(state.weekNotes?.[w.id] ?? '') || 'Add a note for this week'}
                      compact
                      muted={isPast}
                      onFocus={props.onTextFocus}
                      onBlur={props.onTextBlur}
                    />
                  </td>
                </tr>
              );
            });
          })}
          <tr>
            <td
              colSpan={2}
              style={{ left: 0 }}
              className="sticky z-10 border-r border-ink-200 bg-ink-50 px-2 py-1.5"
            >
              <button
                type="button"
                ref={addIterationRef}
                onClick={addIteration}
                title="Add iteration"
                aria-label="Add iteration"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-ink-200 bg-white text-[14px] font-semibold leading-none text-ink-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
              >
                <span aria-hidden="true">+</span>
              </button>
            </td>
            <td colSpan={2 + state.people.length} />
          </tr>
        </tbody>
      </table>

      {picker && !pickerCellGone && (
        <ProjectPicker
          rect={picker.rect}
          projects={activeProjects(state.projects)}
          hasDescoped={state.projects.some(p => p.descoped)}
          onPick={(pid, milestoneId) => {
            props.addAssignment(picker.personId, picker.weekId, pid, milestoneId);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}

const REMOVE_ASSIGNMENT_SELECTOR = 'button[data-remove-assignment]';

function Cell(props: {
  personId: ID;
  personName: string;
  weekId: string;
  weekLabel: string;
  assignments: Assignment[];
  projectsById: Record<ID, Project>;
  isIterEnd: boolean;
  isCurrentWeek: boolean;
  isPastWeek: boolean;
  rowAlt: boolean;
  highlightedProjectId: ID | null;
  extendPreviewProject?: Project;
  extendPreviewMilestone?: Milestone;
  onAdd: (projectId: ID) => void;
  onMove: (assignmentId: ID) => void;
  onRemove: (assignmentId: ID) => void;
  onPick: (rect: DOMRect) => void;
  onStartExtend: (projectId: ID, milestoneId: ID | undefined, pointerId: number) => void;
  onSetMilestone: (assignmentId: ID, milestoneId: ID | undefined) => void;
  lanes?: PersonLanes;
  slots: Record<ID, RunSlot>;
  /** Weeks run down the page, so runs join top to bottom. */
  vertical?: boolean;
}) {
  const [hover, setHover] = useState(false);
  const [milestoneMenu, setMilestoneMenu] = useState<{ assignmentId: ID; rect: DOMRect } | null>(null);
  const cellRef = useRef<HTMLTableCellElement>(null);
  const cellWhere = `${props.personName}, week of ${props.weekLabel}`;
  // Assignment IDs of the removed chip's neighbors (next first), so focus can move to one once it's gone.
  // IDs, not an index: removing a chip can reorder the rest (lanes from `layoutRuns`).
  const removedNeighbors = useRef<ID[] | null>(null);
  const removeAssignment = (assignmentId: ID, button: HTMLElement) => {
    const cell = cellRef.current;
    if (cell && document.activeElement === button) {
      const ids = Array.from(cell.querySelectorAll<HTMLElement>(REMOVE_ASSIGNMENT_SELECTOR)).map(
        b => b.dataset.removeAssignment ?? '',
      );
      const i = ids.indexOf(assignmentId);
      removedNeighbors.current = i < 0 ? [] : [...ids.slice(i + 1), ...ids.slice(0, i).reverse()];
    }
    props.onRemove(assignmentId);
  };
  useLayoutEffect(() => {
    const neighbors = removedNeighbors.current;
    if (neighbors == null) return;
    removedNeighbors.current = null;
    const cell = cellRef.current;
    const active = document.activeElement;
    // Only when the removal dropped focus to the page (or it's still in this cell).
    if (!cell || (active && active !== document.body && !cell.contains(active))) return;
    const buttons = Array.from(cell.querySelectorAll<HTMLElement>(REMOVE_ASSIGNMENT_SELECTOR));
    const byId = new Map(buttons.map(b => [b.dataset.removeAssignment, b]));
    const target = neighbors.map(id => byId.get(id)).find(b => b) ?? buttons[0] ?? cell;
    target.focus();
  }, [props.assignments]);

  const hasUnavailable = props.assignments.some(a => isUnavailable(a.projectId));

  // An N/A cell hides its other assignments, so it takes no new work.
  const onDragOver = (e: React.DragEvent) => {
    if (hasUnavailable) return;
    if (
      e.dataTransfer.types.includes('application/x-project') ||
      e.dataTransfer.types.includes('application/x-assignment')
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = e.dataTransfer.types.includes('application/x-assignment') ? 'move' : 'copy';
      setHover(true);
    }
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setHover(false);
    if (hasUnavailable) return;
    const aid = e.dataTransfer.getData('application/x-assignment');
    if (aid) return props.onMove(aid);
    const pid = e.dataTransfer.getData('application/x-project');
    if (pid) props.onAdd(pid);
  };

  const baseBg = hasUnavailable
    ? 'pattern-stripe-soft'
    : props.isCurrentWeek
    ? (props.rowAlt ? 'bg-amber-50/80 hover:bg-amber-50' : 'bg-amber-50/40 hover:bg-amber-50')
    : props.isPastWeek
    ? (props.rowAlt ? 'bg-ink-100/80 hover:bg-ink-100' : 'bg-ink-50/80 hover:bg-ink-100')
    : props.rowAlt
    ? 'bg-ink-50/70 hover:bg-brand-50/40'
    : 'bg-white hover:bg-brand-50/40';

  const hasHighlightedProject = props.highlightedProjectId != null &&
    props.assignments.some(a => a.projectId === props.highlightedProjectId);

  return (
    <td
      ref={cellRef}
      data-cell="1"
      data-pid={props.personId}
      data-wid={props.weekId}
      className={
        'group/cell relative min-h-[64px] min-w-[160px] ' + (hasUnavailable ? 'cursor-default' : 'cursor-pointer') + ' border-b-2 border-r border-ink-200 dark:border-ink-300 p-1.5 align-middle transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400 ' +
        (props.vertical ? 'h-px ' : '') +
        baseBg +
        (props.isIterEnd ? ' border-r-2 border-r-ink-300 dark:border-r-ink-400' : '') +
        (hover ? ' !bg-brand-50 ring-2 ring-inset ring-brand-400' : '') +
        (props.extendPreviewProject ? ' ring-2 ring-inset ring-brand-400/70' : '') +
        (hasHighlightedProject && !hover ? ' ring-2 ring-inset ring-brand-500 bg-brand-50/30' : '')
      }
      onDragOver={onDragOver}
      onDragLeave={() => setHover(false)}
      onDrop={onDrop}
      onClick={() => !hasUnavailable && cellRef.current && props.onPick(cellRef.current.getBoundingClientRect())}
      onKeyDown={e => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        if (!hasUnavailable && cellRef.current) props.onPick(cellRef.current.getBoundingClientRect());
      }}
      tabIndex={0}
      aria-label={cellLabel(
        cellWhere,
        props.assignments.flatMap(a => {
          const proj = lookupProject(props.projectsById, a.projectId);
          return proj ? [assignmentLabel(proj, milestoneOf(proj, a.milestoneId))] : [];
        }),
        hasUnavailable,
      )}
      title={hasUnavailable ? 'Not on the team this week' : 'Click to add a project, or drag one in'}
    >
      <div
        className={
          props.vertical && props.assignments.length > 0 && !hasUnavailable
            ? 'flex h-full min-h-[48px] flex-row items-stretch gap-1 px-0.5'
            : 'flex min-h-[48px] flex-col items-start justify-center gap-1 px-0.5'
        }
      >
        {hasUnavailable ? (
          <div className="flex w-full items-center justify-center">
            <button
              type="button"
              className="group/na inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-ink-600 transition hover:bg-white/60 hover:text-ink-800"
              title="Click to remove N/A status"
              data-dimmed={props.highlightedProjectId != null || undefined}
              style={props.highlightedProjectId != null ? { opacity: 0.25 } : undefined}
              aria-label={`Remove N/A status for ${cellWhere}`}
              data-remove-assignment={props.assignments.find(a => isUnavailable(a.projectId))?.id}
              onClick={e => {
                e.stopPropagation();
                const ua = props.assignments.find(a => isUnavailable(a.projectId));
                if (ua) removeAssignment(ua.id, e.currentTarget);
              }}
            >
              N/A
              <span className="text-[9px] opacity-0 group-hover/na:opacity-100 group-focus-visible/na:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100" aria-hidden>×</span>
            </button>
          </div>
        ) : (
        <>
        {props.assignments.length === 0 && !props.extendPreviewProject && (
          <span
            className={
              'pointer-events-none w-full select-none text-center transition ' +
              (hover
                ? 'text-[11px] italic font-medium text-brand-600 dark:text-brand-300 opacity-100'
                : 'text-[18px] font-light text-ink-500 opacity-0 group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100')
            }
          >
            {hover ? 'drop here' : '+'}
          </span>
        )}
        {props.extendPreviewProject && (
          <span
            className={
              'pointer-events-none select-none rounded-full border border-dashed border-brand-500/70 px-2.5 py-[3px] text-[11px] font-semibold leading-none opacity-80' +
              (isSentinel(props.extendPreviewProject.id) ? '' : ' chip-tint')
            }
            style={
              isSentinel(props.extendPreviewProject.id)
                ? {
                    background: isPto(props.extendPreviewProject.id)
                      ? 'transparent'
                      : isFR(props.extendPreviewProject.id)
                      ? 'var(--color-amber-100)'
                      : props.extendPreviewProject.color,
                    color: isPto(props.extendPreviewProject.id) || isFR(props.extendPreviewProject.id)
                      ? 'var(--color-ink-600)'
                      : inkFor(props.extendPreviewProject.color),
                  }
                : ({
                    ['--cc' as string]: props.extendPreviewProject.color,
                    ['--cc-dark' as string]: darkBgFor(props.extendPreviewProject.color),
                    ['--cc-dark-ink' as string]: darkInkFor(props.extendPreviewProject.color),
                    // .chip-tint sets its own border color; keep the preview's brand dashed border.
                    borderColor: 'color-mix(in srgb, var(--color-brand-500) 70%, transparent)',
                  } as React.CSSProperties)
            }
          >
            {isPto(props.extendPreviewProject.id) ? (
              <>
                <span aria-hidden>☀</span> PTO
              </>
            ) : isFR(props.extendPreviewProject.id) ? (
              <>
                <span className="text-amber-700" aria-hidden>⚡</span> FR
              </>
            ) : isUnavailable(props.extendPreviewProject.id) ? (
              <>
                <span aria-hidden>∅</span> N/A
              </>
            ) : (
              projectLabel(props.extendPreviewProject)
            )}
            {props.extendPreviewMilestone && (
              <span className="font-medium opacity-80"> · {milestoneLabel(props.extendPreviewMilestone)}</span>
            )}
          </span>
        )}
        {(() => {
          const renderChip = (a: Assignment) => {
            const proj = lookupProject(props.projectsById, a.projectId);
            if (!proj) return null;
            const milestone = milestoneOf(proj, a.milestoneId);
            const openUrl = safeHref(milestone?.url) ?? safeHref(proj.url);
            const slot = props.slots[a.id];
            return (
              <AssignChip
                key={a.id}
                project={proj}
                milestone={milestone}
                where={cellWhere}
                onOpenMilestones={proj.milestones?.length
                  ? rect => setMilestoneMenu({ assignmentId: a.id, rect })
                  : undefined}
                milestoneMenuOpen={milestoneMenu?.assignmentId === a.id}
                assignmentId={a.id}
                isPto={isPto(a.projectId)}
                isFR={isFR(a.projectId)}
                isUnavailable={isUnavailable(a.projectId)}
                muted={props.isPastWeek}
                dimmed={props.highlightedProjectId != null && props.highlightedProjectId !== a.projectId}
                joinPrev={slot?.joinPrev}
                joinNext={slot?.joinNext}
                coverPrevBorder={slot?.joinPrev && !props.weekId.endsWith(':0')}
                vertical={props.vertical}
                onDragStart={e => {
                  e.dataTransfer.setData('application/x-assignment', a.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onClick={e => {
                  e.stopPropagation();
                  if (openUrl) window.open(openUrl, '_blank', 'noopener,noreferrer');
                }}
                onRemove={button => removeAssignment(a.id, button)}
                onStartExtend={pointerId => props.onStartExtend(a.projectId, milestone?.id, pointerId)}
              />
            );
          };
          const laneCount = props.lanes?.count ?? 0;
          if (props.assignments.length === 0 || laneCount === 0) return props.assignments.map(renderChip);
          // Every cell in a person's row (or column) draws the same lanes, so runs line up.
          const lanes: (Assignment | undefined)[] = Array.from({ length: laneCount }, () => undefined);
          const unplaced: Assignment[] = [];
          for (const a of props.assignments) {
            const lane = props.slots[a.id]?.lane;
            if (lane != null && lane < laneCount && !lanes[lane]) lanes[lane] = a;
            else unplaced.push(a);
          }
          return (
            <>
              {lanes.map((a, i) => (
                <div
                  key={i}
                  className={
                    props.vertical
                      ? 'flex min-w-0 flex-1 flex-col justify-center'
                      : 'flex w-full items-center ' + (props.lanes?.tall[i] ? 'h-[34px]' : 'h-[22px]')
                  }
                >
                  {a && renderChip(a)}
                </div>
              ))}
              {unplaced.map(renderChip)}
            </>
          );
        })()}
        </>
        )}
      </div>
      {milestoneMenu && (() => {
        const a = props.assignments.find(x => x.id === milestoneMenu.assignmentId);
        const proj = a && lookupProject(props.projectsById, a.projectId);
        if (!a || !proj?.milestones?.length) return null;
        return (
          <MilestoneMenu
            key={a.id}
            rect={milestoneMenu.rect}
            project={proj}
            currentId={milestoneOf(proj, a.milestoneId)?.id}
            onPick={milestoneId => {
              props.onSetMilestone(a.id, milestoneId);
              setMilestoneMenu(null);
            }}
            onClose={() => setMilestoneMenu(null)}
            onRestoreFocus={() => {
              const cell = cellRef.current;
              if (!cell?.isConnected) return;
              // The chip's ◆ button, unless the pick merged the chip into another one.
              const btn = cell.querySelector<HTMLElement>(`[data-milestone-for="${CSS.escape(a.id)}"]`);
              (btn ?? cell).focus({ preventScroll: true });
            }}
          />
        );
      })()}
    </td>
  );
}

function AssignChip(props: {
  project: Project;
  milestone?: Milestone;
  /** Person and week of the cell, e.g. "Ana, week of Mar 2", for the buttons' accessible names. */
  where: string;
  /** Present when the project has milestones the assignment can be pointed at. */
  onOpenMilestones?: (rect: DOMRect) => void;
  milestoneMenuOpen?: boolean;
  assignmentId?: ID;
  isPto?: boolean;
  isFR?: boolean;
  isUnavailable?: boolean;
  muted?: boolean;
  /** Another project is spotlighted from the Projects panel. */
  dimmed?: boolean;
  /** Continues the same work from the previous / into the next visible week. */
  joinPrev?: boolean;
  joinNext?: boolean;
  /** Reach over the previous cell's border too, so it doesn't split the bar (not at an iteration start). */
  coverPrevBorder?: boolean;
  vertical?: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onClick: (e: React.MouseEvent) => void;
  onRemove: (button: HTMLElement) => void;
  onStartExtend: (pointerId: number) => void;
}) {
  const { project, isPto: pto, isFR: fr, isUnavailable: unavail, joinPrev, joinNext, vertical } = props;
  const isSentinelChip = pto || fr || unavail;
  const chipUrl = safeHref(props.milestone?.url) ?? safeHref(project.url);
  const ink = isSentinelChip ? 'var(--color-ink-700)' : undefined;
  const joined = !!(joinPrev || joinNext);
  const twoLine = !!props.milestone && !isSentinelChip;
  const chipLabel = assignmentLabel(project, props.milestone);
  // Joined segments reach past the cell padding so a run reads as one bar; within an
  // iteration they also cover the previous cell's border (1 px right, or 2 px bottom when vertical).
  const prevReach = props.coverPrevBorder ? (vertical ? 2 : 1) : 0;
  const runClass = vertical
    ? (joined ? ' flex-1 self-stretch !items-start' : ' self-start') +
      (joinPrev ? ' rounded-t-none border-t-0' : '') +
      (joinNext ? ' rounded-b-none border-b-0' : '')
    : (twoLine ? ' h-full' : ' h-[22px]') +
      (joinPrev ? ' rounded-l-none border-l-0' : '') +
      (joinNext ? ' rounded-r-none border-r-0' : '');
  const runStyle: React.CSSProperties = vertical
    ? { marginTop: joinPrev ? -6 - prevReach : undefined, marginBottom: joinNext ? -6 : undefined }
    : joined
    ? {
        marginLeft: joinPrev ? -8 - prevReach : undefined,
        marginRight: joinNext ? -8 : undefined,
        width: `calc(100% + ${(joinPrev ? 8 + prevReach : 0) + (joinNext ? 8 : 0)}px)`,
        maxWidth: 'none',
      }
    : {};
  const baseClass =
    'group/chip relative inline-flex max-w-full min-w-0 cursor-grab items-center gap-1 rounded-md px-2.5 py-[3px] pr-3 text-left text-[11px] font-semibold leading-tight transition-[filter,opacity] active:cursor-grabbing hover:brightness-95' +
    runClass;
  const chipStyle: React.CSSProperties = isSentinelChip
    ? { ...runStyle, color: ink }
    : ({
        ...runStyle,
        ['--cc' as string]: project.color,
        ['--cc-dark' as string]: darkBgFor(project.color),
        ['--cc-dark-ink' as string]: darkInkFor(project.color),
      } as React.CSSProperties);
  // Spotlight dimming is opacity only, so colors and dark mode stay as they are.
  const mutedStyle: React.CSSProperties = props.dimmed
    ? { ...chipStyle, opacity: 0.25 }
    : props.muted
    ? { ...chipStyle, filter: 'saturate(0.55)', opacity: 0.72 }
    : chipStyle;
  return (
    <span
      draggable
      onDragStart={props.onDragStart}
      data-run-cont={joinPrev || undefined}
      data-dimmed={props.dimmed || undefined}
      onClick={props.onClick}
      title={
        pto
          ? 'PTO'
          : fr
          ? 'First responder duty'
          : unavail
          ? 'Not available'
          : projectLabel(project) +
            (props.milestone ? ` · ${milestoneLabel(props.milestone)}` : '') +
            (chipUrl ? `\nClick to open ${chipUrl}` : '') +
            (props.onOpenMilestones ? '\nUse ◆ to pick a milestone' : '')
      }
      className={
        baseClass +
        ' ' +
        (pto
          ? 'border border-dashed border-ink-400/60 pattern-stripe-soft-rev uppercase tracking-[0.06em]'
          : fr
          ? 'border border-amber-400/70 bg-amber-100 uppercase tracking-[0.06em]'
          : unavail
          ? 'border border-ink-400/60 bg-ink-300 uppercase tracking-[0.06em]'
          : 'chip-tint border shadow-[0_1px_2px_rgba(15,23,42,0.04)]') +
        (chipUrl && !isSentinelChip
          ? ' cursor-pointer has-[.chip-link:focus-visible]:outline has-[.chip-link:focus-visible]:outline-2 has-[.chip-link:focus-visible]:outline-offset-1 has-[.chip-link:focus-visible]:outline-brand-500'
          : '')
      }
      style={mutedStyle}
    >
      {chipUrl && !isSentinelChip && (
        // Keyboard and screen-reader way to the link a mouse click on the chip opens; the chip shows its focus ring.
        <a
          href={chipUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="chip-link sr-only"
          aria-label={openLinkLabel(chipLabel, chipUrl)}
          title={openLinkTitle(chipUrl)}
          draggable={false}
          onClick={e => e.stopPropagation()}
        />
      )}
      <span
        className={
          'run-label flex min-w-0 items-center gap-1' +
          (joined ? (vertical ? ' sticky top-10 self-start' : ' sticky left-[136px] sm:left-[208px]') : '')
        }
        aria-hidden={joinPrev || undefined}
      >
      {pto ? (
        <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[10px]" aria-hidden>
          ☀
        </span>
      ) : fr ? (
        <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[10px] text-amber-700" aria-hidden>
          ⚡
        </span>
      ) : unavail ? (
        <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[10px]" aria-hidden>
          ∅
        </span>
      ) : null}
      {twoLine && props.milestone ? (
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate">{projectLabel(project)}</span>
          <span className="flex min-w-0 items-center gap-1 text-[10px] font-medium opacity-80 dark:opacity-100">
            <span className="inline-block h-1.5 w-1.5 shrink-0 rotate-45 rounded-[1px] bg-current opacity-70" aria-hidden />
            <span className="truncate">{milestoneLabel(props.milestone)}</span>
          </span>
        </span>
      ) : (
        <span className="min-w-0 truncate leading-tight">
          {fr ? 'FR' : projectLabel(project)}
        </span>
      )}
      </span>
      {joinPrev && <span className="flex-1" aria-hidden />}
      {props.onOpenMilestones && !isSentinelChip && (
        <button
          type="button"
          aria-label={`${props.milestone ? 'Change milestone of' : 'Pick a milestone for'} ${chipLabel} for ${props.where}`}
          aria-haspopup="menu"
          aria-expanded={!!props.milestoneMenuOpen}
          data-milestone-for={props.assignmentId}
          title={props.milestone ? 'Change milestone' : 'Pick a milestone'}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => {
            e.stopPropagation();
            props.onOpenMilestones!((e.currentTarget as HTMLElement).getBoundingClientRect());
          }}
          className={'relative -my-0.5 ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] opacity-0 transition group-hover/chip:opacity-60 [@media(hover:none)]:opacity-60 [@media(any-pointer:coarse)]:opacity-60 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 hover:!opacity-100 hover:bg-black/15' + CHIP_MILESTONE_HIT_AREA}
        >
          ◆
        </button>
      )}
      <button
        type="button"
        aria-label={`Remove ${chipLabel} for ${props.where}`}
        title={`Remove ${chipLabel}`}
        data-remove-assignment={props.assignmentId}
        onMouseDown={e => e.stopPropagation()}
        onClick={e => {
          e.stopPropagation();
          props.onRemove(e.currentTarget);
        }}
        className={'relative ml-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold opacity-0 transition group-hover/chip:opacity-60 [@media(hover:none)]:opacity-60 [@media(any-pointer:coarse)]:opacity-60 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 hover:!opacity-100 hover:bg-black/15' + CHIP_REMOVE_HIT_AREA}
      >
        <span aria-hidden>×</span>
      </button>
      {/* Run end handle: drag to extend this assignment across consecutive weeks */}
      {!joinNext && <span
        onPointerDown={e => {
          if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
          e.stopPropagation();
          // Touch and pen: no compatibility mouse events, so no native drag or click.
          if (e.pointerType !== 'mouse') e.preventDefault();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          props.onStartExtend(e.pointerId);
        }}
        onMouseDown={e => {
          // Suppress native HTML5 drag (the chip itself is draggable for moves)
          // and the cell-click that would open the picker.
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={e => e.stopPropagation()}
        onDragStart={e => e.preventDefault()}
        title={vertical ? 'Drag down to extend across more weeks' : 'Drag right to extend across more weeks'}
        className={
          'absolute right-0 top-0 z-10 flex h-full w-2 touch-none items-center justify-center opacity-0 transition group-hover/chip:opacity-100 [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100 ' +
          (vertical ? 'cursor-row-resize' : 'cursor-col-resize')
        }
      >
        <span
          className="block h-3 w-[2px] rounded-full bg-current opacity-60"
          aria-hidden
        />
      </span>}
    </span>
  );
}

// Touch screens: invisible 24 × 24 px hit areas for the chip's ◆ and × (WCAG 2.5.8) without a taller chip.
// They meet in the 6 px gap between the buttons, so they don't overlap, and the × area stops where the
// extend handle (the chip's right 8 px) begins.
const CHIP_MILESTONE_HIT_AREA =
  ' [@media(hover:none)]:before:absolute [@media(any-pointer:coarse)]:before:absolute [@media(hover:none)]:before:-inset-y-0.5 [@media(any-pointer:coarse)]:before:-inset-y-0.5 [@media(hover:none)]:before:-left-[5px] [@media(any-pointer:coarse)]:before:-left-[5px] [@media(hover:none)]:before:right-0 [@media(any-pointer:coarse)]:before:right-0';
const CHIP_REMOVE_HIT_AREA =
  ' [@media(hover:none)]:before:absolute [@media(any-pointer:coarse)]:before:absolute [@media(hover:none)]:before:-inset-y-[5px] [@media(any-pointer:coarse)]:before:-inset-y-[5px] [@media(hover:none)]:before:-left-1.5 [@media(any-pointer:coarse)]:before:-left-1.5 [@media(hover:none)]:before:-right-1 [@media(any-pointer:coarse)]:before:-right-1';

function MilestoneMenu(props: {
  rect: DOMRect;
  project: Project;
  currentId?: ID;
  onPick: (milestoneId: ID | undefined) => void;
  onClose: () => void;
  /** Called after the menu closes if focus was left in it or dropped to the page. */
  onRestoreFocus: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  const restoreRef = useRef(props.onRestoreFocus);
  restoreRef.current = props.onRestoreFocus;
  useCloseOnScroll(ref, onClose);

  useEffect(() => {
    const menu = ref.current;
    const first = menu?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ??
      menu?.querySelector<HTMLElement>('[role="menuitemradio"]');
    first?.focus();
    // Skip while the menu is still in the DOM: StrictMode's dev-only effect
    // cleanup runs then, not on a real close.
    return () => {
      const active = document.activeElement;
      if (!menu?.isConnected && (!active || active === document.body || menu?.contains(active))) {
        restoreRef.current();
      }
    };
  }, []);

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    // Let Tab move focus on from the menu button; the menu's items aren't tab stops.
    if (e.key === 'Tab') { onClose(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
    if (!items.length) return;
    e.preventDefault();
    e.stopPropagation();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === 'Home' ? 0
      : e.key === 'End' ? items.length - 1
      : e.key === 'ArrowDown' ? (i + 1) % items.length
      : (i <= 0 ? items.length : i) - 1;
    items[next].focus();
  };

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (isPlainEscape(e)) onClose(); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const milestones = props.project.milestones ?? [];
  const w = 260;
  const h = Math.min(320, 64 + (milestones.length + 1) * 30);
  const { top, left, width, maxHeight } = placePopover(
    props.rect, { width: w, height: h }, { width: window.innerWidth, height: window.innerHeight }, 4, -8,
  );

  const option = (id: ID | undefined, label: string, extra?: React.ReactNode) => {
    const selected = props.currentId === id;
    return (
      <button
        key={id ?? '__none__'}
        type="button"
        role="menuitemradio"
        aria-checked={selected}
        tabIndex={-1}
        title={label}
        onClick={e => { e.stopPropagation(); props.onPick(id); }}
        className={
          'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] transition hover:bg-ink-100 ' +
          (selected ? 'bg-brand-50 font-semibold text-ink-900' : 'text-ink-700')
        }
      >
        <span className="w-3 shrink-0 text-center text-[11px] text-brand-600 dark:text-brand-300" aria-hidden>{selected ? '✓' : ''}</span>
        <span className={'truncate' + (id ? '' : ' italic text-ink-600')}>{label}</span>
        {extra}
      </button>
    );
  };

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={`Milestones of ${projectLabel(props.project)}`}
      onClick={e => e.stopPropagation()}
      onKeyDown={onMenuKeyDown}
      className="anim-pop-in fixed z-50 flex flex-col overflow-hidden rounded-xl border border-ink-200 bg-white shadow-2xl"
      style={{ top, left, width, maxHeight }}
    >
      <div className="flex items-center gap-2 border-b border-ink-200 bg-ink-50/60 px-3 py-2">
        <span className="palette-dot inline-block h-3 w-3 shrink-0 rounded-full border border-black/5" style={fillVars(props.project.color)} />
        <span title={projectLabel(props.project)} className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-500">{projectLabel(props.project)}</span>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5">
        {option(undefined, 'Whole project')}
        {milestones.map(m => option(
          m.id,
          milestoneLabel(m),
          m.releaseDate ? (
            <span className="ml-auto shrink-0 pl-2 text-[10.5px] font-normal tabular-nums text-ink-500">
              {fmtReleaseDate(m.releaseDate)}
            </span>
          ) : null,
        ))}
      </div>
    </div>
  );
}

function ProjectPicker(props: {
  rect: DOMRect;
  projects: Project[];
  /** The plan has projects, but every one is descoped. */
  hasDescoped: boolean;
  onPick: (id: ID, milestoneId?: ID) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  // Read during the first render, before the filter input's autoFocus moves it.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  // Set when the picker closes because focus left it: the close runs during
  // focusout, before focus lands, so the cleanup below must not pull it back.
  const leftByFocus = useRef(false);
  useCloseOnScroll(ref, props.onClose);
  // Hand focus back to the cell that opened the picker, unless the user has
  // already moved it somewhere else. Skip while the popup is still in the DOM:
  // StrictMode's dev-only effect cleanup runs then, not on a real close.
  useEffect(() => {
    const popup = ref.current;
    return () => {
      const active = document.activeElement;
      if (!leftByFocus.current && opener?.isConnected && !popup?.isConnected && (!active || active === document.body || popup?.contains(active))) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [opener]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (isPlainEscape(e)) props.onClose(); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [props]);

  const filtered = filterPickerProjects(props.projects, q);
  // With no project or milestone match, the filter can still name a footer option.
  const sentinelMatch = filtered.length === 0 ? matchSentinelPick(q) : null;
  const enterChoice = pickerEnterChoice(filtered);
  const enterHintId = useId();
  const enterHint = enterChoice ? `Enter picks ${enterChoice.label}` : sentinelMatch ? `Enter picks ${sentinelMatch.label}` : '';
  const noMatch = !sentinelMatch && filtered.length === 0 && props.projects.length > 0;
  const enterHighlight = 'bg-ink-100 ring-2 ring-brand-300';

  const w = 280;
  const h = 340;
  const { top, left, width, maxHeight } = placePopover(
    props.rect, { width: w, height: h }, { width: window.innerWidth, height: window.innerHeight }, 6,
  );

  return (
    <div
      ref={ref}
      className="anim-pop-in fixed z-50 flex flex-col overflow-hidden rounded-xl border border-ink-200 bg-white shadow-2xl"
      style={{ top, left, width, maxHeight }}
      onBlur={e => {
        // Close when keyboard focus moves outside; focus stays where the user put it.
        const next = e.relatedTarget as Node | null;
        if (next && !e.currentTarget.contains(next)) {
          leftByFocus.current = true;
          props.onClose();
        }
      }}
    >
      <div className="border-b border-ink-200 bg-ink-50/60 px-3 py-2">
        <input
          autoFocus
          placeholder="Filter projects…"
          aria-label="Filter projects"
          aria-describedby={enterHintId}
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key !== 'Enter' || isImeEnter(e)) return;
            if (enterChoice) {
              props.onPick(enterChoice.projectId, enterChoice.milestoneId);
            } else if (sentinelMatch) {
              props.onPick(sentinelMatch.id);
            }
          }}
          className="w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
        />
        <span id={enterHintId} className="sr-only">{enterHint}</span>
        {/* Always mounted, so screen readers announce a filter that matches nothing. */}
        <span role="status" className="sr-only">{noMatch ? 'No projects match.' : ''}</span>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5">
        {sentinelMatch ? (
          <div className="px-3 py-6 text-center text-[12px] text-ink-500">
            Press Enter for <span className="font-semibold text-ink-700">{sentinelMatch.label}</span>
          </div>
        ) : noMatch && (
          <div className="px-3 py-6 text-center text-[12px] text-ink-500">No projects match.</div>
        )}
        {props.projects.length === 0 && (
          <div className="px-3 py-4 text-center text-[12px] text-ink-500">
            {props.hasDescoped
              ? 'All projects are descoped — restore one from Descoped in the Projects panel below.'
              : 'No projects yet — add one in the Projects panel below.'}
          </div>
        )}
        {filtered.map(({ project: p, milestones }) => (
          <div key={p.id}>
            <button
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] text-ink-800 transition hover:bg-ink-100 ${
                enterChoice?.projectId === p.id && !enterChoice.milestoneId ? enterHighlight : ''
              }`}
              onClick={() => props.onPick(p.id)}
              title={milestones.length ? `${projectLabel(p)} (no specific milestone)` : projectLabel(p)}
            >
              <span
                className="palette-dot inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-black/5"
                style={fillVars(p.color)}
              />
              <span className="truncate">{projectLabel(p)}</span>
            </button>
            {milestones.map(m => (
              <button
                key={m.id}
                className={`group/ms flex w-full items-center gap-2 rounded-md py-1 pl-[30px] pr-2.5 text-left text-[12px] text-ink-600 transition hover:bg-ink-100 hover:text-ink-900 ${
                  enterChoice?.projectId === p.id && enterChoice.milestoneId === m.id ? enterHighlight : ''
                }`}
                onClick={() => props.onPick(p.id, m.id)}
                title={`${projectLabel(p)} · ${milestoneLabel(m)}`}
                aria-label={`${projectLabel(p)} · ${milestoneLabel(m)}${m.releaseDate ? `, ships ${fmtReleaseDate(m.releaseDate)}` : ''}`}
              >
                <span
                  className="palette-dot inline-block h-2 w-2 shrink-0 rotate-45 rounded-[1px] border border-black/10"
                  style={fillVars(p.color)}
                  aria-hidden
                />
                <span className="truncate">{milestoneLabel(m)}</span>
                {m.releaseDate && (
                  <span className="ml-auto shrink-0 pl-2 text-[10.5px] tabular-nums text-ink-500">
                    {fmtReleaseDate(m.releaseDate)}
                  </span>
                )}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="flex gap-1 border-t border-ink-200 p-1.5">
        {SENTINEL_PICKS.map(opt => (
          <button
            key={opt.id}
            type="button"
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-600 transition hover:bg-ink-100 ${
              sentinelMatch?.id === opt.id ? enterHighlight : ''
            }`}
            onClick={() => props.onPick(opt.id)}
            title={opt.title}
            aria-label={opt.name}
          >
            {opt.swatch}
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const SENTINEL_PICKS: { id: ID; label: string; name: string; title: string; swatch: React.ReactNode }[] = [
  {
    id: PTO_ID,
    label: 'PTO',
    name: 'PTO (time off)',
    title: 'Mark this week as PTO (not a project)',
    swatch: <span className="inline-block h-3 w-3 rounded-full border border-ink-300/70 pattern-stripe-dense" aria-hidden />,
  },
  {
    id: FR_ID,
    label: 'FR',
    name: 'First responder (FR)',
    title: 'Mark this week as first-responder (on-call) duty',
    swatch: (
      <span className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-amber-400/80 bg-amber-100 text-[7px] text-amber-700" aria-hidden>
        ⚡
      </span>
    ),
  },
  {
    id: UNAVAILABLE_ID,
    label: 'N/A',
    name: 'Not available (N/A)',
    title: 'Mark this person as not available this week',
    swatch: <span className="inline-block h-3 w-3 rounded-full border border-ink-400/70 bg-ink-300" aria-hidden />,
  },
];
