import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { replaceSearchParam, searchParam } from './router';
import { milestoneLabel, projectLabel } from './milestones';
import { LoadingScope, ScopePanel, type FoundMilestone, type ScopeStatus } from './ScopePanel';
import { scopeSourceFor, useScopeConfig } from './scopeApi';
import { parseGitHubIssueUrl } from './scope';
import { hadScope, rememberScope } from './scopeSeen';
import type { Milestone, Person, Project } from './types';
import { useModalFocus } from './useModalFocus';
import { PALETTE, colorName, fillVars, inkFor } from './palette';
import { safeHref } from './safeHref';
import { openLinkLabel, openLinkTitle } from './openLink';
import { personLabel } from './personLabel';
import { commitCustomEm, customEmText } from './emCustom';
import { placePopover } from './popoverPosition';
import { focusAfterRemoval } from './focusAfterRemoval';
import { isImeEnter, isPlainEscape } from './ime';
import { fmtReleaseDate } from './releaseDate';
import { fmtNum } from './capacityShared';

/** Chip-style EM values offered in the picker. */
export const EM_CHIPS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
const SYNCED_MILESTONE_REMOVE_TITLE = 'Synced from GitHub: remove it from the epic on GitHub';

const fmtWk = (n: number): string => `${Math.round(n * 10) / 10}`;

export function ReleaseDatePicker({ value, name, onChange, title = "The date you've communicated this project will ship", compact }: {
  value: string | undefined;
  /** Fill a narrow fixed-width parent instead of keeping the default minimum width. */
  compact?: boolean;
  /** What ships on this date, for accessible labels. */
  name: string;
  onChange: (date: string | undefined) => void;
  title?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const openPicker = () => {
    const input = inputRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  };
  return (
    <div className={(compact ? 'w-full ' : 'w-full min-w-[120px] max-w-[160px] ') + 'form-field relative flex h-8 items-center rounded-md border border-ink-200 bg-white transition-colors hover:border-ink-300 focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-200'}>
      <input
        ref={inputRef}
        type="date"
        min="0001-01-01"
        max="9999-12-31"
        value={value ?? ''}
        tabIndex={-1}
        aria-hidden
        onChange={e => onChange(e.currentTarget.value || undefined)}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
      <button
        ref={buttonRef}
        type="button"
        onClick={openPicker}
        title={title}
        aria-label={`Release date for ${name}: ${value ? fmtReleaseDate(value) : 'none'}`}
        className="relative flex h-full min-w-0 flex-1 items-center bg-transparent px-2 text-left text-[12px] tabular-nums text-ink-700 outline-none"
      >
        {value ? (
          <span className="truncate">{fmtReleaseDate(value)}</span>
        ) : (
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="text-ink-500" aria-hidden>
            <rect x="2" y="3" width="12" height="11" rx="1.5" />
            <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" strokeLinecap="round" />
          </svg>
        )}
      </button>
      {value && (
        <button
          type="button"
          onClick={() => {
            // The clear button unmounts, so keep keyboard focus on the date button.
            buttonRef.current?.focus();
            onChange(undefined);
          }}
          title="Clear release date"
          aria-label={`Clear release date for ${name}`}
          className="relative mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
            <path d="m3 3 6 6m0-6-6 6" />
          </svg>
        </button>
      )}
    </div>
  );
}

/* ============================================================ */
/* ColorPopover                                                  */
/* ============================================================ */

export function ColorPopover(props: {
  rect: DOMRect;
  value: string;
  onPick: (c: string) => void;
  onClose: () => void;
  /** Focus moved outside the popover; close it without moving focus back. */
  onFocusLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const swatches = ref.current?.querySelectorAll<HTMLButtonElement>('button');
    const selected = ref.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    (selected ?? swatches?.[0])?.focus();
    // Run once on open; moving focus again on every re-render would fight the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose();
    };
    // Capture on window so Escape closes only the popover, not the project modal behind it.
    const onKey = (e: KeyboardEvent) => {
      if (!isPlainEscape(e)) return;
      e.stopPropagation();
      props.onClose();
    };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [props]);

  // 28 px swatches in 5 columns with 8 px gaps, inside p-3 and a 1 px border.
  const rows = Math.ceil(PALETTE.length / 5);
  const h = rows * 28 + (rows - 1) * 8 + 2 * 12 + 2;
  const { top, left, width, maxHeight } = placePopover(
    props.rect, { width: 200, height: h }, { width: window.innerWidth, height: window.innerHeight }, 6,
  );
  // The modal overlay's backdrop-filter makes it the containing block for `fixed`
  // descendants, so `top: 0` is the top of its scrolled content, not the viewport.
  // Measure where `top: 0; left: 0` lands and offset by it, before the first paint.
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden';
    parent.appendChild(probe);
    const r = probe.getBoundingClientRect();
    probe.remove();
    setOrigin({ x: r.left, y: r.top });
  }, [props.rect]);

  return (
    <div
      ref={ref}
      className={
        'anim-pop-in fixed z-50 rounded-xl border border-ink-200 bg-white p-3 shadow-2xl' +
        (maxHeight < h ? ' overflow-y-auto' : '')
      }
      style={{ top: top - origin.y, left: left - origin.x, width, maxHeight: maxHeight < h ? maxHeight : undefined }}
      role="group"
      aria-label="Project color"
      onBlur={e => {
        const next = e.relatedTarget as Node | null;
        if (next && !e.currentTarget.contains(next)) props.onFocusLeave();
      }}
    >
      <div className="grid grid-cols-5 gap-2">
        {PALETTE.map(({ bg: c, name }) => {
          const selected = c.toLowerCase() === props.value.toLowerCase();
          return (
          <button
            key={c}
            type="button"
            aria-label={name}
            title={name}
            aria-pressed={selected}
            onClick={() => props.onPick(c)}
            className={
              'h-7 w-7 rounded-full border-2 transition hover:scale-110 ' +
              (selected ? 'border-ink-900 ring-2 ring-white ring-offset-1 ring-offset-ink-200' : 'border-transparent')
            }
            style={{ background: c, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.6), 0 1px 2px rgba(15,23,42,0.08)' }}
          />
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================ */
/* EM chip picker (chips for common values + free-form input)    */
/* ============================================================ */

function EmPicker({
  value,
  onChange,
  labelledBy,
  groupRef,
}: {
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  labelledBy?: string;
  groupRef?: React.Ref<HTMLDivElement>;
}) {
  const [customStr, setCustomStr] = useState<string>(() => customEmText(value, EM_CHIPS));
  const customRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setCustomStr(customEmText(value, EM_CHIPS));
  }, [value]);

  const commitCustom = (input: HTMLInputElement) => {
    const result = commitCustomEm(customStr, value, EM_CHIPS, input.validity.badInput);
    if (result.type === 'reset') {
      // Malformed text leaves the state at '', so React wouldn't clear it.
      input.value = result.text;
      setCustomStr(result.text);
    } else if (result.type === 'change') {
      // Also sync the box when the value doesn't change, which skips the effect.
      setCustomStr(customEmText(result.value, EM_CHIPS));
      onChange(result.value);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div ref={groupRef} role="group" aria-labelledby={labelledBy} className="flex flex-wrap items-center gap-1">
        {EM_CHIPS.map(v => (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            aria-label={`${fmtWk(v)} EM`}
            aria-pressed={value === v}
            className={
              'inline-flex h-7 min-w-[32px] items-center justify-center rounded border px-2 text-[12px] font-semibold tabular-nums transition ' +
              (value === v
                ? 'border-brand-600 bg-brand-600 text-[#fff]'
                : 'border-ink-200 bg-white text-ink-600 hover:border-brand-300 hover:text-brand-700')
            }
          >
            {fmtWk(v)}
          </button>
        ))}
        <input
          ref={customRef}
          type="number"
          step={0.5}
          min={0}
          value={customStr}
          onChange={e => setCustomStr(e.target.value)}
          onBlur={e => commitCustom(e.currentTarget)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !isImeEnter(e)) {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }
          }}
          placeholder="#"
          aria-label="Custom estimate in EM"
          title="Custom EM value (e.g. 6, 7.5)"
          className={
            'ml-0.5 h-7 w-[76px] rounded border px-2 text-right text-[12px] font-semibold tabular-nums outline-none transition placeholder:text-ink-500 focus:border-brand-400 focus:ring-2 focus:ring-brand-200 ' +
            (customStr !== ''
              ? 'border-brand-600 bg-brand-50 text-brand-700'
              : 'border-ink-200 bg-white text-ink-700 hover:border-ink-400')
          }
        />
        {value != null && (
          <button
            type="button"
            onClick={() => {
              // The clear button unmounts, so keep keyboard focus on the custom box.
              customRef.current?.focus();
              onChange(undefined);
            }}
            title="Clear estimate"
            aria-label="Clear estimate"
            className="ml-1 inline-flex h-7 items-center rounded border border-transparent px-1.5 text-[11px] text-ink-500 hover:border-ink-200 hover:text-ink-800"
          >
            clear
          </button>
        )}
      </div>
    </div>
  );
}

/* ============================================================ */
/* Milestones                                                    */
/* ============================================================ */

function MilestonesSection(props: {
  project: Project;
  assignedByMilestone: Record<string, number>;
  onAdd: (items: Omit<Milestone, 'id'>[]) => void;
  onUpdate: (milestoneId: string, patch: Partial<Omit<Milestone, 'id'>>) => void;
  onRemove: (milestoneId: string) => void;
  onTextFocus?: () => void;
  onTextBlur?: () => void;
  /** The project links to a GitHub issue whose scope can load, so its synced milestones are kept in sync. */
  linkedToGitHub: boolean;
}) {
  const { project } = props;
  const milestones = project.milestones ?? [];
  const listRef = useRef<HTMLUListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusNew = useRef(false);
  /** Index of a milestone just removed by its Remove button, so focus can move to the row that took its place. */
  const removedAt = useRef<number | null>(null);
  useEffect(() => {
    if (removedAt.current !== null) {
      const i = removedAt.current;
      removedAt.current = null;
      focusAfterRemoval(listRef.current, 'button[data-remove-milestone]:not([aria-disabled="true"])', i, addRef.current);
    }
    if (!focusNew.current) return;
    focusNew.current = false;
    const inputs = listRef.current?.querySelectorAll<HTMLInputElement>('input[data-milestone-name]');
    inputs?.[inputs.length - 1]?.focus();
  }, [milestones.length]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">Milestones</span>
        <span className="flex-1" />
      </div>
      {milestones.length > 0 && (
        <ul ref={listRef} className="flex flex-col gap-1.5">
          {milestones.map((m, i) => {
            const label = milestoneLabel(m);
            const weeks = props.assignedByMilestone[m.id] ?? 0;
            const weeksText = `${weeks} assignment-week${weeks === 1 ? '' : 's'} planned on`;
            const href = safeHref(m.url);
            // A milestone still on the GitHub epic would come back on the next sync, without its ship date.
            // Once the project no longer links to an epic that can sync, it is edited like a manual one.
            const onGitHub = props.linkedToGitHub && !!m.github && !m.goneFromGitHub;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap">
                <span
                  className="palette-dot inline-block h-2 w-2 shrink-0 rotate-45 rounded-[1px] border border-black/10"
                  style={fillVars(project.color)}
                  aria-hidden
                />
                <input
                  data-milestone-name
                  value={m.name}
                  onChange={e => props.onUpdate(m.id, { name: e.target.value })}
                  onFocus={props.onTextFocus}
                  onBlur={props.onTextBlur}
                  readOnly={onGitHub}
                  title={m.goneFromGitHub
                    ? `${label}\nNot on GitHub anymore: no longer a Batch sub-issue of the epic. Kept so its ship date and assignments are not lost; remove it when you are done with it.`
                    : onGitHub ? `${m.name} (synced from GitHub)` : m.name || undefined}
                  placeholder="Milestone name"
                  aria-label={`Name of milestone ${i + 1}`}
                  className={(m.goneFromGitHub ? 'line-through decoration-amber-500 !border-amber-300 !bg-amber-50 ' : '') + (onGitHub ? 'cursor-default bg-ink-50 ' : 'bg-white hover:border-ink-300 ') + "h-8 min-w-0 grow shrink basis-[calc(100%-1rem)] sm:basis-0 rounded-md border border-ink-200 px-2.5 text-[12.5px] text-ink-800 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"}
                />
                <div className="ml-4 w-[124px] shrink-0 sm:ml-0">
                  <ReleaseDatePicker
                    compact
                    value={m.releaseDate}
                    name={`${projectLabel(project)} · ${label}`}
                    title="The date you've communicated this milestone will ship"
                    onChange={releaseDate => props.onUpdate(m.id, { releaseDate })}
                  />
                </div>
                <span
                  className="w-9 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-ink-500"
                  title={`${weeksText} this milestone`}
                >
                  <span aria-hidden>{weeks} wk</span>
                  <span className="sr-only">{`${weeksText} ${label}`}</span>
                </span>
                <div className="flex shrink-0 items-center gap-0.5">
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={openLinkTitle(m.url ?? href)}
                    aria-label={openLinkLabel(label, href)}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-500 transition hover:bg-brand-50 hover:text-brand-600 dark:hover:text-brand-300"
                  >
                    <span aria-hidden>↗</span>
                  </a>
                ) : (
                  <span className="w-7 shrink-0" aria-hidden />
                )}
                <button
                  type="button"
                  data-remove-milestone
                  aria-disabled={onGitHub || undefined}
                  onClick={() => {
                    if (onGitHub) return;
                    removedAt.current = milestones.slice(0, i).filter(o => !props.linkedToGitHub || !o.github || o.goneFromGitHub).length;
                    props.onRemove(m.id);
                  }}
                  title={onGitHub ? SYNCED_MILESTONE_REMOVE_TITLE : 'Remove milestone'}
                  aria-label={`Remove milestone ${label}`}
                  className={'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ' + (onGitHub
                    ? 'cursor-not-allowed text-ink-300'
                    : 'text-ink-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:text-rose-400')}
                >
                  ×
                </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <button
        ref={addRef}
        type="button"
        onClick={() => {
          focusNew.current = true;
          props.onAdd([{ name: '' }]);
        }}
        className="self-start rounded-md px-1.5 py-1 text-[12px] font-medium text-brand-600 dark:text-brand-300 transition hover:bg-brand-50"
      >
        <span aria-hidden="true">+</span> Add milestone
      </button>
    </div>
  );
}

/* ============================================================ */
/* ProjectEditModal                                              */
/* ============================================================ */

/** A field the editor can open focused on, instead of the name. */
export type ProjectEditField = 'dri' | 'estimate' | 'notes';

export function ProjectEditModal(props: {
  project: Project;
  /** Focus this field on open (e.g. the projects table cell that opened it); the name otherwise. */
  initialField?: ProjectEditField;
  people: Person[];
  /** Planned engineering-months, from `deriveCapacity`'s `plannedEMByProject`. */
  plannedEM: number;
  onUpdate: (patch: Partial<Project>) => void;
  /** Undo snapshots for text fields: taken on focus, recorded on blur if the plan changed. */
  onTextFocus?: () => void;
  onTextBlur?: () => void;
  onRemove: () => void;
  onClose: () => void;
  isNew?: boolean;
  /** The plan's slug, for loading scope from the server. */
  slug?: string;
  /** All projects in the plan, so milestones can show linked projects' release dates. */
  projects?: Project[];
  onAddMilestones: (items: Omit<Milestone, 'id'>[]) => void;
  /** Sync the project's milestones with those found on its GitHub epic. */
  onSyncMilestones: (found: FoundMilestone[]) => void;
  onUpdateMilestone: (milestoneId: string, patch: Partial<Omit<Milestone, 'id'>>) => void;
  onRemoveMilestone: (milestoneId: string) => void;
  /** Assignment-weeks per milestone of this project. */
  assignedByMilestone?: Record<string, number>;
}) {
  const { project, plannedEM } = props;
  const swatchRef = useRef<HTMLButtonElement>(null);
  const [colorOpen, setColorOpen] = useState(false);
  const [colorRect, setColorRect] = useState<DOMRect | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const estimateRef = useRef<HTMLDivElement>(null);
  const driRef = useRef<HTMLSelectElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  useModalFocus(dialogRef);
  // Focus the name with the caret at its start, so a long name reads from
  // its first word instead of opening scrolled to its end. A passive effect
  // after useModalFocus, so the focus trap records the opener to return to.
  useEffect(() => {
    const field = props.initialField;
    if (field) {
      const group = estimateRef.current;
      const target: HTMLElement | null | undefined =
        field === 'dri' ? driRef.current
        : field === 'notes' ? notesRef.current
        : group?.querySelector<HTMLElement>('button[aria-pressed="true"]')
          ?? (project.estimateEM != null ? group?.querySelector<HTMLElement>('input') : null)
          ?? group?.querySelector<HTMLElement>('button');
      if (target) {
        target.focus();
        return;
      }
    }
    const input = nameRef.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(0, 0);
    input.scrollLeft = 0;
  }, []);
  const estimateLabelId = useId();
  const urlInputId = useId();
  const scopeConfig = useScopeConfig();
  const [scope, setScope] = useState<{ url: string; status: ScopeStatus } | null>(null);
  const onScopeStatus = useCallback((status: ScopeStatus, url: string) => {
    setScope({ url, status });
    if (status !== 'loading') rememberScope(url, status === 'content');
  }, []);
  // Links can point at one milestone: /<slug>/p/<projectId>?milestone=<issue number>.
  const [milestone, setMilestone] = useState(() => Number(searchParam('milestone')) || undefined);
  const onMilestoneChange = useCallback((next: number | null) => {
    setMilestone(next ?? undefined);
    replaceSearchParam('milestone', next == null ? null : String(next));
  }, []);
  const openedUrl = useRef(props.project.url);
  const scopeUrl = props.slug ? scopeSourceFor(props.project.url, scopeConfig)?.issue.url : undefined;
  const latestScopeUrl = useRef(scopeUrl);
  latestScopeUrl.current = scopeUrl;
  const syncMilestones = useRef(props.onSyncMilestones);
  syncMilestones.current = props.onSyncMilestones;
  const onMilestonesFound = useCallback(
    (items: FoundMilestone[]) => { if (scopeUrl && latestScopeUrl.current === scopeUrl) syncMilestones.current(items); },
    [scopeUrl],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (isPlainEscape(e)) props.onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [props]);

  const ink = inkFor(project.color);
  const est = project.estimateEM;
  let badgeClass = 'bg-ink-100 text-ink-600 border-ink-200';
  let badgeText = fmtNum(plannedEM, 2);
  if (est != null && est > 0) {
    badgeText = `${fmtNum(plannedEM, 2)} / ${fmtNum(est, 2)}`;
    if (plannedEM > est + 0.01) badgeClass = 'bg-rose-50 text-rose-700 border-rose-200 font-semibold';
    else if (Math.abs(plannedEM - est) <= 0.01) badgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold';
    else badgeClass = 'bg-ink-100 text-ink-700 border-ink-200';
  } else if (plannedEM === 0) {
    badgeClass = 'bg-transparent text-ink-500 border-transparent';
  }
  // Projects linked to a GitHub issue the planner can read get scope tracking automatically.
  const tracked = props.slug ? scopeSourceFor(project.url, scopeConfig) : null;
  const trackedUrl = tracked?.issue.url;
  // Until the server's config is known, a GitHub issue link counts as linked, so synced milestones don't flash editable.
  const linkedToGitHub = !!props.slug && (!!tracked || (scopeConfig === null && !!parseGitHubIssueUrl(project.url)));
  const scopeStatus: ScopeStatus = trackedUrl && scope?.url === trackedUrl ? scope.status : 'loading';
  // A link's milestone belongs to the issue the project pointed at when it opened.
  const linkMilestone = project.url === openedUrl.current ? milestone : undefined;
  // Open wide right away for issues that showed scope before, instead of growing once loaded.
  const expectScope = useMemo(
    () => !!trackedUrl && (linkMilestone != null || hadScope(trackedUrl)),
    [trackedUrl, linkMilestone],
  );
  const wide = !!tracked && (scopeStatus === 'content' || (scopeStatus === 'loading' && expectScope));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-backdrop/40 dark:bg-backdrop/60 px-4 py-12 backdrop-blur-sm"
      onMouseDown={e => { if (e.target === e.currentTarget) props.onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={projectLabel(project)}
        tabIndex={-1}
        className={
          'anim-pop-in w-full outline-none rounded-2xl border border-ink-200 bg-white shadow-2xl ' +
          (wide ? 'max-w-[1200px] lg:grid lg:grid-cols-[512px_minmax(0,1fr)]' : 'max-w-lg')
        }
      >
        <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-3.5 lg:col-span-2">
          <div className="flex items-center gap-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Project</span>
            {tracked && scopeStatus === 'loading' && !wide && <LoadingScope />}
          </div>
          <button
            type="button"
            onClick={props.onClose}
            title="Close"
            aria-label="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-500 hover:bg-ink-100 hover:text-ink-800"
          >
            ×
          </button>
        </div>
        <div className="flex flex-col gap-4 px-5 py-5">
          <div className="flex items-end gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">Color</span>
              <button
                ref={swatchRef}
                type="button"
                onClick={() => {
                  if (swatchRef.current) setColorRect(swatchRef.current.getBoundingClientRect());
                  setColorOpen(true);
                }}
                title="Click to change color"
                aria-label={`Project color: ${colorName(project.color)}`}
                aria-expanded={colorOpen}
                className="inline-flex h-9 w-12 items-center justify-center rounded-full border shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_1px_2px_rgba(15,23,42,0.06)] transition hover:-translate-y-px hover:shadow-md"
                style={{ background: project.color, color: ink, borderColor: 'rgba(15,23,42,0.08)' }}
              >
                <span aria-hidden="true" className="text-[10px] tracking-tighter opacity-50">⋮⋮</span>
              </button>
              {colorOpen && colorRect && (
                <ColorPopover
                  rect={colorRect}
                  value={project.color}
                  onPick={c => { props.onUpdate({ color: c }); setColorOpen(false); swatchRef.current?.focus(); }}
                  onClose={() => { setColorOpen(false); swatchRef.current?.focus(); }}
                  onFocusLeave={() => setColorOpen(false)}
                />
              )}
            </div>
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">Name</span>
              <input
                ref={nameRef}
                className="h-9 w-full rounded-md border border-ink-200 bg-white px-3 text-[14px] font-semibold text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
                value={project.name}
                onChange={e => props.onUpdate({ name: e.target.value })}
                onFocus={props.onTextFocus}
                onBlur={props.onTextBlur}
                placeholder="Untitled project"
                onKeyDown={e => {
                  if (e.key === 'Enter' && !isImeEnter(e)) {
                    // Keep this Enter from also clicking the opener that gets focus back.
                    e.preventDefault();
                    props.onClose();
                  }
                }}
              />
            </label>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-baseline gap-2">
              <span id={estimateLabelId} className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">Estimated EM</span>
              <span className="flex-1" />
              <div className="flex items-baseline gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">Planned</span>
                <span
                  className={'inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-[2px] text-[11.5px] tabular-nums ' + badgeClass}
                  title={est != null && est > 0 ? `${fmtNum(plannedEM, 2)} planned / ${fmtNum(est, 2)} estimated EM` : 'Planned EM across all assignments'}
                >
                  {badgeText} <span className="text-[10px]">EM</span>
                </span>
              </div>
            </div>
            <EmPicker
              value={project.estimateEM}
              onChange={n => props.onUpdate({ estimateEM: n })}
              labelledBy={estimateLabelId}
              groupRef={estimateRef}
            />
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">DRI</span>
            <select
              ref={driRef}
              className="h-9 rounded-md border border-ink-200 bg-white px-2 text-[13px] outline-none transition hover:border-ink-300 focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
              value={project.driId ?? ''}
              onChange={e => props.onUpdate({ driId: e.target.value || null })}
            >
              <option value="">— None —</option>
              {props.people.map(p => (
                <option key={p.id} value={p.id}>{personLabel(p)}</option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">Release date</span>
            <ReleaseDatePicker
              value={project.releaseDate}
              name={projectLabel(project)}
              onChange={releaseDate => props.onUpdate({ releaseDate })}
            />
          </div>

          <MilestonesSection
            project={project}
            assignedByMilestone={props.assignedByMilestone ?? {}}
            onAdd={props.onAddMilestones}
            onUpdate={props.onUpdateMilestone}
            onRemove={props.onRemoveMilestone}
            onTextFocus={props.onTextFocus}
            onTextBlur={props.onTextBlur}
            linkedToGitHub={linkedToGitHub}
          />

          <div className="flex flex-col gap-1">
            <label htmlFor={urlInputId} className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">URL</label>
            <div className="flex items-center gap-1.5">
              <input
                id={urlInputId}
                type="url"
                placeholder="https://github.com/.../issues/123"
                value={project.url ?? ''}
                onChange={e => props.onUpdate({ url: e.target.value || undefined })}
                onFocus={props.onTextFocus}
                onBlur={props.onTextBlur}
                className="h-9 min-w-0 flex-1 rounded-md border border-ink-200 bg-white px-3 text-[13px] outline-none transition hover:border-ink-300 focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
                onKeyDown={e => {
                  if (e.key === 'Enter' && !isImeEnter(e)) {
                    // Keep this Enter from also clicking the opener that gets focus back.
                    e.preventDefault();
                    props.onClose();
                  }
                }}
              />
              {safeHref(project.url) && (
                <a
                  href={safeHref(project.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={openLinkTitle(project.url ?? '')}
                  aria-label={openLinkLabel(projectLabel(project), project.url ?? '')}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-ink-200 bg-white text-ink-500 transition hover:bg-brand-50 hover:text-brand-600 dark:hover:text-brand-300"
                >
                  ↗
                </a>
              )}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-500">Notes</span>
            <textarea
              ref={notesRef}
              value={project.notes ?? ''}
              onChange={e => props.onUpdate({ notes: e.target.value || undefined })}
              onFocus={props.onTextFocus}
              onBlur={props.onTextBlur}
              rows={3}
              placeholder="Scope, dependencies, risks, links to docs…"
              className="resize-y rounded-md border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-800 outline-none transition placeholder:text-ink-500 focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
            />
          </label>
        </div>
        {tracked && props.slug && (
          <div
            className={'min-w-0 border-t border-ink-100 px-5 ' + (
              wide ? 'py-5 lg:border-l lg:border-t-0' : scopeStatus === 'notice' ? 'py-3' : 'hidden'
            )}
          >
            <ScopePanel
              key={tracked.issue.url}
              slug={props.slug}
              issue={tracked.issue}
              source={tracked.source}
              releaseDate={project.releaseDate}
              projects={props.projects ?? []}
              settleMs={project.url === openedUrl.current ? 0 : undefined}
              onStatusChange={onScopeStatus}
              milestone={linkMilestone}
              onMilestoneChange={onMilestoneChange}
              milestones={project.milestones}
              onMilestonesFound={onMilestonesFound}
            />
          </div>
        )}
        {!props.isNew && (
          <div className="sticky -bottom-12 flex items-center rounded-b-2xl border-t border-ink-100 bg-white px-5 py-2.5 lg:col-span-2">
            <button
              type="button"
              onClick={() => {
                props.onRemove();
                props.onClose();
              }}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-rose-200 bg-white px-3 text-[12.5px] text-rose-600 dark:text-rose-400 transition hover:bg-rose-50"
            >
              Delete project
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
