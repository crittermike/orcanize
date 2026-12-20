import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent } from 'react';
import { bufferRowNames, capacityPill, clampToRange, computeSegments, DEFAULT_QUARTER, descopedTitle, estimateEmptyMessage, fmtNum, numberInputValue, quarterInputWarnings, segmentLabelParts, type BarSegment, type CapacityInfo } from './capacityShared';
import { ReleaseDatePicker, type ProjectEditField } from './ProjectModal';
import { useModalFocus } from './useModalFocus';
import { isPlainEscape } from './ime';
import { fillVars } from './palette';
import { safeHref } from './safeHref';
import { openLinkLabel, openLinkTitle } from './openLink';
import { personLabel } from './personLabel';
import { projectLabel } from './milestones';
import { movedMessage, repeatSafeStatus } from './moveAnnouncement';
import { focusAfterRemoval } from './focusAfterRemoval';
import { nameInitial } from './nameInitial';
import type { Buffer, Person, PlanState, Project, Quarter } from './types';

type ID = string;

export const DEFAULT_BUFFERS: Buffer[] = [
  { id: 'b-hiring', label: 'Hiring & onboarding buffer', pct: 5 },
  { id: 'b-unplanned', label: 'Unplanned work / overhead', pct: 5 },
  { id: 'b-pto', label: 'Vacation & holidays', pct: 9 },
];

export function ensureQuarter(s: PlanState): Quarter {
  return s.quarter ?? DEFAULT_QUARTER;
}

/* ============================================================ */
/* Capacity bars (Estimate + Actual stacked in one section)      */
/* ============================================================ */

function BarRow({
  label,
  segments,
  capacityEM,
  capacityPct,
  hasConfiguredQuarter,
  emptyMessage,
  total,
  capacity,
  hideDelta,
  highlightedProjectId,
  onHoverProject,
  onClick,
  markerVariant = 'standalone',
}: {
  label: string;
  segments: BarSegment[];
  capacityEM: number;
  capacityPct: number;
  hasConfiguredQuarter: boolean;
  emptyMessage: string;
  total: number;
  capacity: number;
  hideDelta?: boolean;
  highlightedProjectId?: ID | null;
  onHoverProject?: (id: ID | null) => void;
  onClick?: () => void;
  markerVariant?: 'standalone' | 'top' | 'bottom';
}) {
  const pill = capacityPill(capacity, total, hasConfiguredQuarter);
  const { over, under } = pill;
  const hasHover = highlightedProjectId != null;
  // Local hover — only show the tooltip on the bar the cursor is actually over,
  // even though `highlightedProjectId` is shared across both bars for cross-chart highlight.
  const [localHoverId, setLocalHoverId] = useState<ID | null>(null);
  const hovered = segments.find(s => s.id === localHoverId) || null;

  // Refs to each segment element so we can fixed-position a tooltip above it
  // (the bars live inside an overflow-hidden panel, so an absolutely-positioned
  // tooltip would get clipped).
  const segRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [tooltipBox, setTooltipBox] = useState<{ left: number; top: number; placement: 'above' | 'below' } | null>(null);

  useLayoutEffect(() => {
    if (!hovered) {
      setTooltipBox(null);
      return;
    }
    const el = segRefs.current[hovered.id];
    if (!el) {
      setTooltipBox(null);
      return;
    }
    const update = () => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      // Prefer above; flip below if there isn't ~36px of room above
      const placement: 'above' | 'below' = r.top > 36 ? 'above' : 'below';
      const top = placement === 'above' ? r.top - 6 : r.bottom + 6;
      setTooltipBox({ left: cx, top, placement });
    };
    update();
    // Re-read on scroll/resize while the hover persists
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [hovered]);

  // The bar's width, so segment labels are drawn only when they fit (see segmentLabelParts).
  const barRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const measure = () => setBarWidth(el.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const breakdownId = useId();
  const barLabel =
    `${label}: ${fmtNum(total, 2)} EM` +
    (hasConfiguredQuarter ? ` of ${fmtNum(capacity, 2)} EM capacity` : '') +
    (onClick ? '. Edit the quarter' : '');

  const handleSegmentEnter = (id: ID) => {
    setLocalHoverId(id);
    onHoverProject?.(id);
  };
  const handleBarLeave = () => {
    setLocalHoverId(null);
    onHoverProject?.(null);
  };

  return (
    <div className="flex items-center gap-3">
      <div className="w-[68px] shrink-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">
        {label}
      </div>
      <div
        ref={barRef}
        role={onClick ? 'button' : 'img'}
        tabIndex={onClick ? 0 : undefined}
        aria-label={barLabel}
        aria-describedby={breakdownId}
        className={'relative min-h-9 flex-1 overflow-visible rounded-lg bg-ink-100' + (onClick ? ' cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600' : '')}
        onMouseLeave={handleBarLeave}
        onClick={onClick}
        onKeyDown={onClick ? e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        } : undefined}
      >
        {segments.map(seg => {
          const isHovered = highlightedProjectId === seg.id;
          const isDimmed = hasHover && !isHovered;
          // When the capacity marker crosses this segment, keep the label on the larger side of it.
          const showMarker = hasConfiguredQuarter && capacityEM > 0 && capacityPct < 100;
          const split = showMarker && capacityPct > seg.startPct && capacityPct < seg.startPct + seg.pct
            ? (capacityPct - seg.startPct) / seg.pct
            : null;
          const labelOnRight = split != null && split < 0.5;
          const roomPct = split == null ? seg.pct : seg.pct * (labelOnRight ? 1 - split : split);
          const labelStyle = split == null
            ? undefined
            : labelOnRight
              ? { marginLeft: `calc(${split * 100}% + 2px)`, width: `calc(${(1 - split) * 100}% - 2px)` }
              : { maxWidth: `calc(${split * 100}% - 8px)` };
          const numberText = fmtNum(seg.em, 2);
          const show = segmentLabelParts(roomPct, barWidth, numberText, split == null ? 0 : 8);
          return (
            <div
              key={seg.id}
              ref={el => { segRefs.current[seg.id] = el; }}
              onMouseEnter={() => handleSegmentEnter(seg.id)}
              className={
                'palette-fill absolute top-0 flex h-full items-center overflow-hidden px-1.5 text-[10px] font-semibold tabular-nums transition-[transform,box-shadow,opacity] duration-100 ' +
                (seg.overCapacity ? 'palette-fill-over ' : '') +
                (isHovered ? 'z-10 -translate-y-px shadow-md ring-2 ring-ink-900 ring-offset-1 ring-offset-white' : '')
              }
              style={{
                left: `${seg.startPct}%`,
                width: `${seg.pct}%`,
                ...fillVars(seg.color),
                opacity: isDimmed ? 0.35 : 1,
                justifyContent: show.name || split != null ? 'flex-start' : 'center',
              }}
            >
              {show.number && (
                <span className="flex w-full min-w-0 items-baseline gap-1.5" style={labelStyle}>
                  {show.name && (
                    <span className="min-w-0 flex-1 truncate font-medium opacity-90">{seg.name}</span>
                  )}
                  <span className="shrink-0">{numberText}</span>
                </span>
              )}
            </div>
          );
        })}
        {hasConfiguredQuarter && capacityEM > 0 && capacityPct < 100 && (
          <div
            className={
              'pointer-events-none absolute w-[2px] bg-ink-900 ' +
              (markerVariant === 'top'
                ? '-top-1 -bottom-[11px]'
                : markerVariant === 'bottom'
                  ? '-top-[11px] -bottom-1'
                  : '-top-1 -bottom-1')
            }
            style={{ left: `calc(${capacityPct}% - 1px)` }}
            title={`Capacity: ${fmtNum(capacityEM, 2)} EM`}
          >
            {markerVariant !== 'bottom' && (
              <div
                className={'absolute bottom-full mb-0.5 whitespace-nowrap text-[10px] font-semibold tabular-nums text-ink-700' + (onClick ? ' pointer-events-auto hover:underline' : '')}
                style={capacityPct > 90 ? { right: 0 } : { left: '50%', transform: 'translateX(-50%)' }}
                title={onClick ? 'Quarter setup' : undefined}
              >
                {fmtNum(capacityEM, 2)} EM
              </div>
            )}
          </div>
        )}
        {segments.length === 0 && (
          // In flow, not absolute, so the bar grows when the message wraps on a narrow screen.
          <div className="flex min-h-9 items-center justify-center px-2 py-1 text-center text-[11px] leading-tight text-ink-600">
            {emptyMessage}
          </div>
        )}
      </div>
      <span id={breakdownId} className="sr-only">
        {segments.length === 0
          ? emptyMessage
          : segments.map(seg => `${seg.name}: ${fmtNum(seg.em, 2)} EM${seg.overCapacity ? ', over capacity' : ''}`).join('; ')}
      </span>
      {hovered && tooltipBox && (
        <div
          className="pointer-events-none fixed z-50 whitespace-nowrap rounded-md bg-ink-900 px-2 py-1 text-[11px] font-semibold text-white shadow-lg"
          style={{
            left: tooltipBox.left,
            top: tooltipBox.top,
            transform:
              tooltipBox.placement === 'above'
                ? 'translate(-50%, -100%)'
                : 'translate(-50%, 0)',
          }}
          role="tooltip"
        >
          <span>{hovered.name}</span>
          <span className="ml-1.5 text-[10px] font-normal opacity-80">
            {fmtNum(hovered.em, 2)} EM{hovered.overCapacity ? ' · over capacity' : ''}
          </span>
          <span
            className={
              'absolute left-1/2 h-0 w-0 -translate-x-1/2 border-x-[5px] border-x-transparent ' +
              (tooltipBox.placement === 'above'
                ? 'top-full border-t-[5px] border-t-ink-900'
                : 'bottom-full border-b-[5px] border-b-ink-900')
            }
            aria-hidden
          />
        </div>
      )}
      <div className="w-[120px] shrink-0 text-right">
        {hideDelta || (!over && !under) ? (
          <div className="text-[12px] font-semibold tabular-nums text-ink-500">
            {hasConfiguredQuarter ? 'On target' : ''}
          </div>
        ) : (
          <div
            className={
              'inline-flex items-baseline gap-1 rounded-md px-2 py-1 text-[12px] font-semibold tabular-nums ' +
              (over ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700')
            }
            title={pill.title}
          >
            <span>{pill.amount}</span>
            <span className="text-[10px] font-normal">EM {over ? 'over' : 'unplanned'}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function CapacityBars({
  info,
  initiatives,
  onConfigureQuarter,
  highlightedProjectId,
  onHoverProject,
}: {
  info: CapacityInfo;
  initiatives: Project[];
  onConfigureQuarter?: () => void;
  highlightedProjectId?: ID | null;
  onHoverProject?: (id: ID | null) => void;
}) {
  const { capacityEM, demandEM, hasConfiguredQuarter, plannedEMByProject, plannedEM: totalPlanned } = info;

  const max = Math.max(capacityEM, demandEM, totalPlanned, 1);
  const capacityPct = Math.min(100, (capacityEM / max) * 100);

  const estimateSegments = computeSegments(
    initiatives,
    p => p.estimateEM ?? 0,
    max,
    capacityEM,
    hasConfiguredQuarter,
  );
  const actualSegments = computeSegments(
    initiatives,
    p => plannedEMByProject[p.id] ?? 0,
    max,
    capacityEM,
    hasConfiguredQuarter,
  );

  return (
    <div className={'space-y-2.5' + (hasConfiguredQuarter && capacityEM > 0 && capacityPct < 100 ? ' pt-3.5' : '')}>
      <BarRow
        label="Estimate"
        segments={estimateSegments}
        capacityEM={capacityEM}
        capacityPct={capacityPct}
        hasConfiguredQuarter={hasConfiguredQuarter}
        emptyMessage={estimateEmptyMessage(hasConfiguredQuarter, initiatives.length > 0)}
        total={demandEM}
        capacity={capacityEM}
        highlightedProjectId={highlightedProjectId}
        onHoverProject={onHoverProject}
        onClick={onConfigureQuarter}
        markerVariant="top"
      />
      <BarRow
        label="Actual"
        segments={actualSegments}
        capacityEM={capacityEM}
        capacityPct={capacityPct}
        hasConfiguredQuarter={hasConfiguredQuarter}
        emptyMessage="Nothing planned yet. Click a chart cell above to add a project, or drag one in."
        total={totalPlanned}
        capacity={capacityEM}
        highlightedProjectId={highlightedProjectId}
        onHoverProject={onHoverProject}
        onClick={onConfigureQuarter}
        markerVariant="bottom"
      />
    </div>
  );
}

/* ============================================================ */
/* Quarter modal                                                  */
/* ============================================================ */

export function QuarterModal({
  open,
  onClose,
  info,
  updateQuarter,
  editQuarterText,
  addBuffer,
  updateBuffer,
  editBufferText,
  removeBuffer,
  installDefaultBuffers,
  saveDefaultQuarter,
  onTextFocus,
  onTextBlur,
  onNumberFocus,
  onNumberBlur,
}: {
  open: boolean;
  onClose: () => void;
  info: CapacityInfo;
  updateQuarter: (patch: Partial<Quarter>) => void;
  addBuffer: () => void;
  updateBuffer: (id: ID, patch: Partial<Buffer>) => void;
  /** Free-text edits that don't push undo; onTextFocus / onTextBlur record one step per edit. */
  editQuarterText: (patch: Partial<Quarter>) => void;
  editBufferText: (id: ID, patch: Partial<Pick<Buffer, 'label' | 'note'>>) => void;
  removeBuffer: (id: ID) => void;
  installDefaultBuffers: () => void;
  /** Saves the shown defaults as the plan's quarter (Done while it is unset). */
  saveDefaultQuarter: () => void;
  onTextFocus: () => void;
  onTextBlur: () => void;
  /** Number fields: updateQuarter / updateBuffer record one undo step per focused edit. */
  onNumberFocus: () => void;
  onNumberBlur: () => void;
}) {
  // Escape can close the modal mid-edit without a blur; still record the edit.
  const onTextBlurRef = useRef(onTextBlur);
  onTextBlurRef.current = onTextBlur;
  const onNumberBlurRef = useRef(onNumberBlur);
  onNumberBlurRef.current = onNumberBlur;
  useEffect(
    () => () => {
      onTextBlurRef.current();
      onNumberBlurRef.current();
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (isPlainEscape(e)) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, open);

  const bufferListRef = useRef<HTMLTableSectionElement>(null);
  const addBufferRef = useRef<HTMLButtonElement>(null);
  /** Index of a buffer just removed by its Remove button, so focus can move to the row that took its place. */
  const removedBufferAt = useRef<number | null>(null);
  /** Set by Install defaults, whose button unmounts once the buffers exist. */
  const installedDefaults = useRef(false);
  /** Set by Add buffer, so the new row's label is focused with its default text selected. */
  const addedBuffer = useRef(false);
  useEffect(() => {
    if (addedBuffer.current) {
      addedBuffer.current = false;
      const labels = bufferListRef.current?.querySelectorAll<HTMLInputElement>('input[data-buffer-label]');
      const last = labels?.[labels.length - 1];
      if (last) {
        last.focus();
        last.select();
      }
      return;
    }
    if (installedDefaults.current) {
      installedDefaults.current = false;
      const first = bufferListRef.current?.querySelector<HTMLInputElement>('input');
      (first ?? addBufferRef.current)?.focus();
      return;
    }
    if (removedBufferAt.current === null) return;
    const i = removedBufferAt.current;
    removedBufferAt.current = null;
    focusAfterRemoval(bufferListRef.current, 'button[data-remove-buffer]', i, addBufferRef.current);
  }, [info.quarter.buffers.length]);

  if (!open) return null;

  const { quarter, minusFR, bufferPctSum, remainingPct, quarterEM, hasConfiguredQuarter } = info;
  const bufferNames = bufferRowNames(quarter.buffers);
  const warnings = quarterInputWarnings(info);
  const frMismatch = info.frWeeksInPlan > 0 && info.frWeeksInPlan !== quarter.firstResponderWeeks;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-backdrop/40 dark:bg-backdrop/60 px-4 py-10 backdrop-blur-sm"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quarter-modal-title"
        tabIndex={-1}
        className="w-full max-w-3xl rounded-2xl bg-white shadow-xl outline-none"
      >
        <div className="flex items-center gap-3 border-b border-ink-100 px-5 py-3.5">
          <h2 id="quarter-modal-title" className="text-[15px] font-semibold tracking-tight text-ink-900">Quarter setup</h2>
          {!hasConfiguredQuarter && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-amber-700">
              Defaults
            </span>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-500 transition hover:bg-ink-100 hover:text-ink-700"
          >
            ×
          </button>
        </div>

        <div className="px-5 pb-5 pt-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <NumberField
              label="Engineers"
              value={quarter.engineers}
              onChange={n => updateQuarter({ engineers: n })}
              onFocus={onNumberFocus}
              onBlur={onNumberBlur}
              step={0.25}
              min={0}
            />
            <NumberField
              label="Weeks in quarter"
              value={quarter.weeksInQuarter}
              onChange={n => updateQuarter({ weeksInQuarter: n })}
              onFocus={onNumberFocus}
              onBlur={onNumberBlur}
              step={1}
              min={1}
            />
            <NumberField
              label="First responder weeks"
              value={quarter.firstResponderWeeks}
              onChange={n => updateQuarter({ firstResponderWeeks: n })}
              onFocus={onNumberFocus}
              onBlur={onNumberBlur}
              step={1}
              min={0}
              hint={
                [
                  warnings.firstResponder,
                  info.frWeeksInPlan > 0
                    ? `${info.frWeeksInPlan} marked in plan${frMismatch ? ' — click to sync' : ''}`
                    : warnings.firstResponder
                      ? null
                      : 'Total person-weeks reserved for on-call rotation',
                ].filter(Boolean).join(' · ')
              }
              hintTone={frMismatch || warnings.firstResponder ? 'warn' : undefined}
              onHintClick={
                frMismatch
                  ? () => updateQuarter({ firstResponderWeeks: info.frWeeksInPlan })
                  : undefined
              }
            />
          </div>

          <label className="mt-3 block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-500">
              Engineers — notes
            </span>
            <textarea
              value={quarter.engineersNote ?? ''}
              onChange={e => editQuarterText({ engineersNote: e.target.value })}
              onFocus={onTextFocus}
              onBlur={onTextBlur}
              rows={2}
              placeholder="e.g. SE1 backfill, Sofia ramp 0.75, Steve off-team"
              className="block w-full resize-y rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
            />
          </label>

          <div className="mt-5">
            <div className="mb-2 flex items-center gap-2">
              <h3 className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-600">Buffers</h3>
              <span className="flex-1" />
              {quarter.buffers.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    installedDefaults.current = true;
                    installDefaultBuffers();
                  }}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-ink-200 bg-white px-2 text-[11px] font-medium text-ink-600 hover:bg-ink-50"
                >
                  Install defaults
                </button>
              )}
              <button
                ref={addBufferRef}
                type="button"
                onClick={() => {
                  addedBuffer.current = true;
                  addBuffer();
                }}
                aria-label="Add buffer"
                className="inline-flex h-6 items-center gap-1 rounded-md bg-ink-100 px-2 text-[11px] font-medium text-ink-700 hover:bg-ink-200"
              >
                <span aria-hidden="true">+</span> Buffer
              </button>
            </div>

            {quarter.buffers.length === 0 ? (
              <div className="rounded-lg border border-dashed border-ink-200 bg-ink-50/40 px-4 py-4 text-center text-[12px] text-ink-500">
                No buffers yet. Add one for things like PTO, on-call overhead, or unplanned work.
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-ink-200">
                <table className="w-full">
                  <thead>
                    <tr className="bg-ink-50 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-500">
                      <th className="px-1 py-1.5 sm:px-3 text-left">Label</th>
                      <th className="w-[72px] sm:w-[108px] px-1 py-1.5 sm:px-3 text-right">%</th>
                      <th className="w-[110px] sm:w-auto px-1 py-1.5 sm:px-3 text-left">Note</th>
                      <th className="w-[32px] sm:w-[40px] px-1 py-1.5 sm:px-3">
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody ref={bufferListRef} className="divide-y divide-ink-100">
                    {quarter.buffers.map((b, i) => {
                      const rowName = bufferNames[i];
                      return (
                      <tr key={b.id}>
                        <td className="px-1 py-1.5 sm:px-3">
                          <input
                            aria-label={`Label for buffer ${i + 1}`}
                            data-buffer-label
                            value={b.label}
                            onChange={e => editBufferText(b.id, { label: e.target.value })}
                            onFocus={onTextFocus}
                            onBlur={onTextBlur}
                            placeholder={`Buffer ${i + 1}`}
                            title={b.label || undefined}
                            className="w-full text-ellipsis rounded-md border border-transparent bg-transparent px-1 py-1 sm:px-1.5 text-[13px] text-ink-900 outline-none transition placeholder:text-ink-500 hover:bg-ink-50 focus:border-ink-300 focus:bg-white focus:ring-2 focus:ring-brand-200"
                          />
                        </td>
                        <td className="whitespace-nowrap px-1 py-1.5 sm:px-3 text-right">
                          <BufferPctInput
                            label={`Percent for ${rowName}`}
                            value={b.pct}
                            onChange={n => updateBuffer(b.id, { pct: n })}
                            onFocus={onNumberFocus}
                            onBlur={onNumberBlur}
                          />
                          <span className="ml-0.5 text-[11px] text-ink-500">%</span>
                        </td>
                        <td className="px-1 py-1.5 sm:px-3">
                          <input
                            aria-label={`Note for ${rowName}`}
                            value={b.note ?? ''}
                            onChange={e => editBufferText(b.id, { note: e.target.value || undefined })}
                            onFocus={onTextFocus}
                            onBlur={onTextBlur}
                            placeholder="optional note"
                            title={b.note || undefined}
                            className="w-full text-ellipsis rounded-md border border-transparent bg-transparent px-1 py-1 sm:px-1.5 text-[12.5px] text-ink-600 outline-none transition placeholder:text-ink-500 hover:bg-ink-50 focus:border-ink-300 focus:bg-white focus:ring-2 focus:ring-brand-200"
                          />
                        </td>
                        <td className="px-1 py-1.5 sm:px-3">
                          <button
                            type="button"
                            data-remove-buffer
                            onClick={() => {
                              removedBufferAt.current = i;
                              removeBuffer(b.id);
                            }}
                            title="Remove buffer"
                            aria-label={`Remove buffer ${rowName}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-500 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:text-rose-400"
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                      );
                    })}
                    <tr className="bg-ink-50/60 text-[12px]">
                      <td className="px-1 py-1.5 sm:px-3 text-right font-semibold text-ink-600">Subtotal remaining</td>
                      <td className={`px-1 py-1.5 sm:px-3 text-right font-semibold tabular-nums ${warnings.buffers ? 'text-amber-700' : 'text-ink-900'}`}>{fmtNum(remainingPct, 2)}%</td>
                      <td className={`px-1 py-1.5 sm:px-3 text-[11px] ${warnings.buffers ? 'text-amber-700' : 'text-ink-500'}`}>
                        {fmtNum(bufferPctSum, 2)}% subtracted
                        {warnings.buffers && <span className="block font-medium">{warnings.buffers}</span>}
                      </td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="mt-5 rounded-lg border border-ink-200 bg-gradient-to-br from-brand-50/50 to-white px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">
                  Engineering months of capacity
                </div>
                <div className="mt-0.5 text-[11.5px] text-ink-500">
                  <span className="tabular-nums">{fmtNum(quarter.engineers, 2)}</span> eng ×{' '}
                  <span className="tabular-nums">{quarter.weeksInQuarter}</span> wk
                  {quarter.firstResponderWeeks > 0 && (
                    <> − <span className="tabular-nums">{quarter.firstResponderWeeks}</span> FR</>
                  )}{' '}
                  = <span className={`tabular-nums${warnings.firstResponder ? ' font-semibold text-amber-700' : ''}`}>{fmtNum(minusFR, 2)}</span> person-wk
                  {bufferPctSum > 0 && (
                    <> × <span className={`tabular-nums${warnings.buffers ? ' font-semibold text-amber-700' : ''}`}>{fmtNum(remainingPct, 2)}%</span></>
                  )}{' '}
                  ÷ <span className="tabular-nums">{quarter.weeksPerEM}</span> wk/EM
                </div>
              </div>
              <div className="text-right">
                <div className="text-[32px] font-bold leading-none tabular-nums text-ink-900">
                  {fmtNum(quarterEM, 2)}
                </div>
                <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-500">EM</div>
                {!hasConfiguredQuarter && (
                  <div className="mt-1 text-[11px] text-amber-700">Not saved yet — Done saves it</div>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => {
                if (!hasConfiguredQuarter) saveDefaultQuarter();
                onClose();
              }}
              className="inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 text-[13px] font-semibold text-[#fff] shadow-sm transition hover:bg-[#6d28d9] active:scale-[0.98]"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================ */
/* Initiatives block                                             */
/* ============================================================ */

export function PrioritizationTable({
  initiatives,
  descopedCount = 0,
  people,
  peopleById,
  capacityEM,
  demandEM,
  fitMarkerIndex,
  showWhatFits,
  addInitiative,
  updateProject,
  descopeInitiative,
  removeInitiative,
  moveProjectToIndex,
  plannedEMByProject,
  doneProjectIds,
  onEdit,
  highlightedProjectId,
  onHoverProject,
}: {
  initiatives: Project[];
  descopedCount?: number;
  people: Person[];
  peopleById: Record<ID, Person>;
  capacityEM: number;
  demandEM: number;
  fitMarkerIndex: number;
  showWhatFits: boolean;
  addInitiative: () => void;
  updateProject: (id: ID, patch: Partial<Project>) => void;
  descopeInitiative: (id: ID) => void;
  removeInitiative: (id: ID) => void;
  moveProjectToIndex: (id: ID, targetIndex: number) => void;
  plannedEMByProject: Record<ID, number>;
  doneProjectIds?: Set<ID>;
  onEdit: (id: ID, field?: ProjectEditField) => void;
  highlightedProjectId?: ID | null;
  onHoverProject?: (id: ID | null) => void;
}) {
  void capacityEM; void demandEM; void people; // people reserved for future inline pickers
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [dragOverPos, setDragOverPos] = useState<'before' | 'after'>('before');
  const [draggingId, setDraggingId] = useState<ID | null>(null);
  const [moveStatus, setMoveStatus] = useState('');

  const clearDragState = () => {
    setDragOverIdx(null);
    setDraggingId(null);
  };

  if (initiatives.length === 0) {
    return (
      <div className="px-6 py-12 text-center text-[13px] text-ink-500">
        {descopedCount > 0 ? 'All projects are descoped. Restore one from Descoped below, or click' : 'No projects yet. Click'}{' '}
        <button
          type="button"
          onClick={addInitiative}
          className="rounded bg-ink-100 px-1.5 py-0.5 font-semibold text-ink-700 hover:bg-ink-200"
        >
          <span aria-hidden="true">+</span> Add project
        </button>
        {descopedCount > 0 ? '.' : <>{' '}to start.</>}
      </div>
    );
  }
  return (
    <>
    <span role="status" className="sr-only">{moveStatus}</span>
    <table
      className="w-full"
      onMouseLeave={onHoverProject ? e => onHoverProject(focusedRowProjectId(e.currentTarget)) : undefined}
      onDragEnd={clearDragState}
    >
      <thead>
        <tr className="border-b border-ink-200 bg-ink-50/60 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-500">
          <th className="w-[52px] px-2 py-2 text-center">#</th>
          <th className="px-2 py-2 text-left">Project</th>
          <th className="w-[120px] px-2 py-2 text-left">DRI</th>
          <th className="w-[180px] px-2 py-2 text-right">Estimate (Eng Months)</th>
          <th scope="col" className="w-[190px] whitespace-nowrap px-2 py-2 text-left" title="Communicated ship date">Release date</th>
          <th className="w-[20%] px-2 py-2 text-left">Notes</th>
          <th className="w-[100px] px-2 py-2 text-right">Actions</th>
        </tr>
      </thead>
      <tbody>
        {initiatives.map((p, idx) => (
          <InitiativeRow
            key={p.id}
            project={p}
            index={idx}
            dri={p.driId ? peopleById[p.driId] ?? null : null}
            showWhatFits={showWhatFits}
            pastFitLine={fitMarkerIndex !== -1 && idx >= fitMarkerIndex}
            isFitLine={showWhatFits && idx === fitMarkerIndex}
            plannedEM={plannedEMByProject[p.id] ?? 0}
            isDone={doneProjectIds?.has(p.id) ?? false}
            isHighlighted={highlightedProjectId === p.id}
            isDimmed={highlightedProjectId != null && highlightedProjectId !== p.id}
            isBeingDragged={draggingId === p.id}
            dropIndicator={dragOverIdx === idx ? dragOverPos : null}
            onHover={onHoverProject ? () => onHoverProject(p.id) : undefined}
            onFocusLeave={onHoverProject ? row => onHoverProject(hoveredRowProjectId(row)) : undefined}
            onUpdate={patch => updateProject(p.id, patch)}
            onEdit={field => onEdit(p.id, field)}
            onDescope={() => descopeInitiative(p.id)}
            onDelete={() => removeInitiative(p.id)}
            onDragStart={() => setDraggingId(p.id)}
            onMoveBy={delta => {
              const target = idx + delta;
              if (target < 0 || target >= initiatives.length) return false;
              moveProjectToIndex(p.id, target);
              const message = movedMessage(projectLabel(p), target, initiatives.length);
              setMoveStatus(prev => repeatSafeStatus(prev, message));
              return true;
            }}
            onDragOverRow={pos => {
              if (draggingId == null) return;
              setDragOverIdx(idx);
              setDragOverPos(pos);
            }}
            onDropRow={() => {
              if (!draggingId) return;
              const fromIdx = initiatives.findIndex(it => it.id === draggingId);
              if (fromIdx === -1) {
                clearDragState();
                return;
              }
              let target = idx + (dragOverPos === 'after' ? 1 : 0);
              if (fromIdx < target) target -= 1;
              if (target !== fromIdx) {
                moveProjectToIndex(draggingId, target);
              }
              clearDragState();
            }}
          />
        ))}
      </tbody>
    </table>
    </>
  );
}

/** The project whose row holds keyboard focus, so the chart spotlight stays on it after the pointer leaves. */
function focusedRowProjectId(table: HTMLElement): ID | null {
  const active = document.activeElement;
  if (!active || !table.contains(active)) return null;
  return active.closest<HTMLElement>('tr[data-project-row]')?.dataset.projectRow ?? null;
}

/** The project row under the pointer, so the spotlight follows it once focus leaves another row. */
function hoveredRowProjectId(row: HTMLElement): ID | null {
  const hovered = row.closest('tbody')?.querySelector<HTMLElement>('tr[data-project-row]:hover');
  return hovered?.dataset.projectRow ?? null;
}

function InitiativeRow({
  project,
  index,
  dri,
  showWhatFits,
  pastFitLine,
  isFitLine,
  plannedEM,
  isDone,
  isHighlighted,
  isDimmed,
  isBeingDragged,
  dropIndicator,
  onHover,
  onFocusLeave,
  onUpdate,
  onEdit,
  onDescope,
  onDelete,
  onDragStart,
  onMoveBy,
  onDragOverRow,
  onDropRow,
}: {
  project: Project;
  index: number;
  dri: Person | null;
  showWhatFits: boolean;
  pastFitLine: boolean;
  isFitLine: boolean;
  plannedEM: number;
  isDone: boolean;
  isHighlighted?: boolean;
  isDimmed?: boolean;
  isBeingDragged?: boolean;
  dropIndicator: 'before' | 'after' | null;
  onHover?: () => void;
  onFocusLeave?: (row: HTMLElement) => void;
  onUpdate: (patch: Partial<Project>) => void;
  onEdit: (field?: ProjectEditField) => void;
  onDescope: () => void;
  onDelete: () => void;
  onDragStart: () => void;
  onMoveBy: (delta: -1 | 1) => boolean;
  onDragOverRow: (pos: 'before' | 'after') => void;
  onDropRow: () => void;
}) {
  const fadedClass = isDimmed ? 'opacity-60' : '';
  // A tint, not opacity, so over-capacity rows stay readable and editable.
  const highlightClass = isHighlighted
    ? 'bg-amber-50/70 ring-1 ring-inset ring-amber-300/70'
    : showWhatFits && pastFitLine
      ? 'bg-ink-50/70'
      : '';
  const draggingClass = isBeingDragged ? 'opacity-40' : '';
  const handleRef = useRef<HTMLButtonElement>(null);
  const refocusHandle = useRef(false);
  // Reordering moves this row's DOM node, which can drop focus; put it back on the handle.
  useLayoutEffect(() => {
    if (!refocusHandle.current) return;
    refocusHandle.current = false;
    handleRef.current?.focus();
  }, [index]);

  const est = project.estimateEM;
  let emBadgeClass = 'border-transparent text-ink-500';
  let emBadgeText = '—';
  let emBadgeTitle = 'Click to set estimate';
  if (est != null) {
    emBadgeText = plannedEM > 0.01 ? `${fmtNum(plannedEM, 2)} / ${fmtNum(est, 2)}` : fmtNum(est, 2);
    emBadgeClass = 'border-ink-200 dark:border-ink-400 dark:hover:border-ink-500 bg-white text-ink-800 font-semibold';
    if (plannedEM > est + 0.01) emBadgeClass = 'border-rose-200 bg-rose-50 text-rose-700 font-semibold';
    else if (Math.abs(plannedEM - est) <= 0.01 && plannedEM > 0) emBadgeClass = 'border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold';
    emBadgeTitle = `Estimated ${fmtNum(est, 2)} EM · planned ${fmtNum(plannedEM, 2)} EM — click to edit`;
  } else if (plannedEM > 0.01) {
    emBadgeText = `${fmtNum(plannedEM, 2)} / —`;
    emBadgeClass = 'border-ink-200 dark:border-ink-400 dark:hover:border-ink-500 bg-white text-ink-600';
    emBadgeTitle = `Planned ${fmtNum(plannedEM, 2)} EM, no estimate — click to set`;
  }

  const label = projectLabel(project);
  // Starts with the badge's visible text (WCAG 2.5.3 Label in Name), so speech input can target it.
  const emLabel =
    `${emBadgeText} EM: ${est != null ? `estimate for ${label}, ${fmtNum(est, 2)} EM` : `no estimate for ${label}`}` +
    (plannedEM > 0.01 ? `, ${fmtNum(plannedEM, 2)} EM planned` : '');

  const handleRowDragOver = (e: React.DragEvent<HTMLTableRowElement>) => {
    if (!e.dataTransfer.types.includes('application/x-reorder-project')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    onDragOverRow(e.clientY < midY ? 'before' : 'after');
  };
  const handleRowDrop = (e: React.DragEvent<HTMLTableRowElement>) => {
    if (!e.dataTransfer.types.includes('application/x-reorder-project')) return;
    e.preventDefault();
    onDropRow();
  };

  const indicatorClass = dropIndicator === 'before'
    ? 'border-t-2 border-t-brand-500'
    : dropIndicator === 'after'
      ? 'border-b-2 border-b-brand-500'
      : 'border-b border-ink-100';

  return (
    <>
      {isFitLine && showWhatFits && (
        <tr aria-hidden>
          <td colSpan={7} className="border-t border-rose-200 px-3 pb-0.5 pt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
            Over capacity
          </td>
        </tr>
      )}
      <tr
        data-project-row={project.id}
        onMouseEnter={onHover}
        onFocus={onHover}
        onBlur={e => {
          // Moving within the row keeps the spotlight; the next row's focus sets its own.
          if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
          onFocusLeave?.(e.currentTarget);
        }}
        onDragOver={handleRowDragOver}
        onDrop={handleRowDrop}
        className={'group align-middle transition ' + indicatorClass + ' ' + highlightClass + ' ' + fadedClass + ' ' + draggingClass}
      >
        <td className="px-2 py-2 text-center align-middle">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              ref={handleRef}
              aria-label={`Reorder ${label} (drag or use arrow keys)`}
              title="Drag or use arrow keys to reorder"
              draggable
              onKeyDown={e => {
                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                e.preventDefault();
                refocusHandle.current = onMoveBy(e.key === 'ArrowUp' ? -1 : 1);
              }}
              onDragStart={e => {
                e.dataTransfer.setData('application/x-reorder-project', project.id);
                e.dataTransfer.effectAllowed = 'move';
                onDragStart();
              }}
              className="-mx-[7px] -my-[5px] inline-flex h-6 w-6 shrink-0 cursor-grab items-center justify-center text-ink-500 opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 hover:text-ink-700 active:cursor-grabbing [@media(hover:none)]:opacity-100 [@media(any-pointer:coarse)]:opacity-100"
            >
              <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden>
                <g fill="currentColor">
                  <circle cx="2" cy="2" r="1.25" />
                  <circle cx="8" cy="2" r="1.25" />
                  <circle cx="2" cy="7" r="1.25" />
                  <circle cx="8" cy="7" r="1.25" />
                  <circle cx="2" cy="12" r="1.25" />
                  <circle cx="8" cy="12" r="1.25" />
                </g>
              </svg>
            </button>
            <span className="text-[12px] font-semibold tabular-nums text-ink-700" data-rank>{index + 1}</span>
          </div>
        </td>
        <td className="px-2 py-2">
          <button
            type="button"
            onClick={() => onEdit()}
            data-edit-project
            title={`${label} — click to edit`}
            aria-label={label + (showWhatFits && pastFitLine ? ', over capacity' : '') + (isDone ? ', done' : '')}
            className="inline-flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left"
          >
            <span
              className="palette-fill inline-flex h-5 shrink-0 cursor-grab items-center rounded-full border border-black/5 px-2 text-[11px] font-semibold tracking-tight active:cursor-grabbing"
              style={fillVars(project.color)}
              draggable
              onDragStart={e => {
                e.stopPropagation();
                e.dataTransfer.setData('application/x-project', project.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              title="Drag to chart to assign"
              aria-hidden
            >
              {nameInitial(project.name)}
            </span>
            <span className={'truncate text-[13.5px] font-medium ' + (isDone ? 'text-ink-500' : 'text-ink-900')}>
              {project.name.trim() ? label : <span className="italic text-ink-500">{label}</span>}
            </span>
            {isDone && (
              <span className="shrink-0 text-[11.5px] font-medium text-emerald-700" title="Issue closed as completed">
                ✓ Done
              </span>
            )}
          </button>
        </td>
        <td className="px-2 py-2 align-middle">
          <button
            type="button"
            onClick={() => onEdit('dri')}
            title={dri ? `DRI: ${personLabel(dri)} — click to edit` : 'No DRI — click to set'}
            aria-label={`DRI for ${label}: ${dri ? personLabel(dri) : 'none'}`}
            className="block w-full truncate rounded-md px-1.5 py-1 text-left text-[12.5px]"
          >
            {dri
              ? <span className="truncate text-ink-700">{personLabel(dri)}</span>
              : <span className="italic text-ink-500">—</span>}
          </button>
        </td>
        <td className="px-2 py-2 text-right align-middle">
          <button
            type="button"
            onClick={() => onEdit('estimate')}
            title={emBadgeTitle}
            aria-label={emLabel}
            className={
              'inline-flex h-7 items-center justify-end gap-1 whitespace-nowrap rounded-full border px-3 text-[12.5px] tabular-nums transition hover:border-ink-300 ' +
              emBadgeClass
            }
          >
            {emBadgeText}{' '}
            <span className="text-[10px]">EM</span>
          </button>
        </td>
        <td className="px-2 py-2 align-middle">
          <ReleaseDatePicker
            value={project.releaseDate}
            name={label}
            onChange={releaseDate => onUpdate({ releaseDate })}
          />
        </td>
        <td className="max-w-0 px-2 py-2 align-middle">
          <button
            type="button"
            onClick={() => onEdit('notes')}
            title={project.notes || 'Click to add notes'}
            aria-label={`Notes for ${label}${project.notes ? `: ${project.notes}` : ': none'}`}
            className="block w-full truncate rounded-md px-1.5 py-1 text-left text-[12.5px] text-ink-600"
          >
            {project.notes
              ? <span className="truncate">{project.notes}</span>
              : <span className="italic text-ink-500">—</span>}
          </button>
        </td>
        <td className="px-2 py-2 text-right align-middle">
          <div className="inline-flex items-center gap-0.5">
            {safeHref(project.url) && (
              <a
                href={safeHref(project.url)}
                target="_blank"
                rel="noopener noreferrer"
                title={openLinkTitle(project.url ?? '')}
                aria-label={openLinkLabel(label, project.url ?? '')}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-ink-500 transition hover:bg-brand-50 hover:text-brand-600 dark:hover:text-brand-300"
                onClick={e => e.stopPropagation()}
              >
                <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 3H3v8h8V9" />
                  <path d="M8 2h4v4" />
                  <path d="M12 2l-5 5" />
                </svg>
              </a>
            )}
            <button
              type="button"
              onClick={onDescope}
              data-descope-project={project.id}
              title="Descope (hides from chart, recoverable)"
              aria-label={`Descope ${label}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-ink-500 transition hover:bg-amber-50 hover:text-amber-700"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="4" cy="11" r="2.2" />
                <circle cx="12" cy="11" r="2.2" />
                <path d="M5.8 9.5L13.5 3" />
                <path d="M10.2 9.5L2.5 3" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onDelete}
              data-delete-project
              title="Delete project and its chart assignments"
              aria-label={`Delete ${label}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-ink-500 transition hover:bg-rose-50 hover:text-rose-700"
            >
              <TrashIcon />
            </button>
          </div>
        </td>
      </tr>
    </>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 4.5h10" />
      <path d="M6 4.5V3a1 1 0 011-1h2a1 1 0 011 1v1.5" />
      <path d="M4.5 4.5l.7 8.5a1 1 0 001 .9h3.6a1 1 0 001-.9l.7-8.5" />
      <path d="M7 7.5v4" />
      <path d="M9 7.5v4" />
    </svg>
  );
}

/* ============================================================ */
/* Descoped drawer                                               */
/* ============================================================ */

export function DescopedDrawer({
  descoped,
  descopedEM,
  restoreInitiative,
  removeInitiative,
  onEdit,
}: {
  descoped: Project[];
  /** From `deriveCapacity`'s `descopedEM`. */
  descopedEM: number;
  restoreInitiative: (id: ID) => void;
  removeInitiative: (id: ID) => void;
  /** Opens the project editor for a descoped project. */
  onEdit: (id: ID) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="border-t border-ink-200 bg-white" data-descoped-drawer>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 bg-ink-50/40 px-5 py-3 text-left transition hover:bg-ink-50"
      >
        <span className="text-[15px] font-semibold tracking-tight text-ink-900">Descoped</span>
        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink-600">
          {descoped.length}
        </span>
        {descopedEM > 0 && (
          <span className="text-[12px] text-ink-500">≈ {fmtNum(descopedEM, 2)} EM cut</span>
        )}
        <span className="flex-1" />
        <span className="text-[12px] text-ink-500">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <ul className="divide-y divide-ink-100">
          {descoped.map(p => (
            <li key={p.id} className="flex items-center gap-2 px-5 py-2">
              <span
                className="palette-dot inline-block h-3 w-3 shrink-0 rounded-full border border-black/5"
                style={fillVars(p.color)}
                aria-hidden
              />
              <button
                type="button"
                onClick={() => onEdit(p.id)}
                data-edit-descoped
                title={descopedTitle(p)}
                aria-label={`${projectLabel(p)}, descoped`}
                className="flex min-w-0 flex-1 items-baseline gap-2 rounded text-left"
              >
                <span className="min-w-0 truncate text-[13px] text-ink-600 line-through">{projectLabel(p)}</span>
                {p.estimateEM != null && (
                  <span className="shrink-0 text-[11px] tabular-nums text-ink-500 line-through">{fmtNum(p.estimateEM, 2)} EM</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => restoreInitiative(p.id)}
                data-restore-descoped
                title="Restore (shows on chart again)"
                aria-label={`Restore ${projectLabel(p)}`}
                className="inline-flex h-6 items-center rounded border border-ink-200 dark:border-ink-400 bg-white px-2 text-[11px] font-medium text-ink-600 transition hover:border-emerald-300 dark:hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
              >
                ↩ Restore
              </button>
              <button
                type="button"
                onClick={() => removeInitiative(p.id)}
                data-delete-descoped
                title="Delete project and its chart assignments"
                aria-label={`Delete ${projectLabel(p)}`}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-500 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:text-rose-400"
              >
                <TrashIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ============================================================ */
/* Number field                                                  */
/* ============================================================ */

/**
 * Props for a number input that keeps its own text, so it can sit empty mid-edit
 * without saving a value; blurring an empty or invalid field saves the clamped 0.
 * Malformed text the input reports as `badInput` (e.g. `6e`) puts the saved value
 * back instead, saving nothing.
 */
function useNumberText({
  value,
  onChange,
  onBlur,
  min,
  max,
}: {
  value: number;
  onChange: (n: number) => void;
  onBlur?: () => void;
  min?: number;
  max?: number;
}) {
  const shown = Number.isFinite(value) ? value : 0;
  const [text, setText] = useState(String(shown));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setText(t => {
      if (t.trim() === '') return document.activeElement === ref.current ? t : String(shown);
      return Number(t) === shown ? t : String(shown);
    });
  }, [shown]);
  return {
    ref,
    value: text,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const n = numberInputValue(e.target.value, min, max);
      setText(n != null && n !== Number(e.target.value) ? String(n) : e.target.value);
      if (n != null) onChange(n);
    },
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      if (e.currentTarget.validity.badInput) {
        setText(String(shown));
        onBlur?.();
        return;
      }
      const n = numberInputValue(text, min, max) ?? clampToRange(0, min, max);
      setText(String(n));
      if (n !== shown) onChange(n);
      onBlur?.();
    },
  };
}

function BufferPctInput({
  label,
  value,
  onChange,
  onFocus,
  onBlur,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const field = useNumberText({ value, onChange, onBlur, min: 0, max: 100 });
  return (
    <input
      type="number"
      step={0.5}
      min={0}
      max={100}
      aria-label={label}
      {...field}
      onFocus={onFocus}
      className="w-[52px] sm:w-[72px] max-sm:[appearance:textfield] max-sm:[&::-webkit-inner-spin-button]:appearance-none max-sm:[&::-webkit-outer-spin-button]:appearance-none rounded-md border border-ink-200 bg-white px-1 sm:px-1.5 py-1 text-right text-[13px] text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
    />
  );
}

function NumberField({
  label,
  value,
  onChange,
  onFocus,
  onBlur,
  step = 1,
  min,
  max,
  hint,
  hintTone,
  onHintClick,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
  hintTone?: 'warn';
  onHintClick?: () => void;
}) {
  const hintColor = hintTone === 'warn' ? 'text-amber-700' : 'text-ink-500';
  const field = useNumberText({ value, onChange, onBlur, min, max });
  const inputId = useId();
  const hintId = useId();
  return (
    <div className="block">
      <label htmlFor={inputId} className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-500">
        {label}
      </label>
      <input
        id={inputId}
        aria-describedby={hint ? hintId : undefined}
        type="number"
        step={step}
        min={min}
        max={max}
        {...field}
        onFocus={onFocus}
        className="block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[14px] tabular-nums text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
      />
      {hint && (
        onHintClick ? (
          <button
            id={hintId}
            type="button"
            onClick={() => {
              onHintClick();
              // The hint stops being a button once synced; keep focus in the field it describes.
              field.ref.current?.focus();
            }}
            className={`mt-1 inline-flex cursor-pointer rounded text-left text-[11px] underline-offset-2 transition hover:underline ${hintColor}`}
          >
            {hint}
          </button>
        ) : (
          <span id={hintId} className={`mt-1 block text-[11px] ${hintColor}`}>{hint}</span>
        )
      )}
    </div>
  );
}
/* ---------------------------------------------------------------- */
