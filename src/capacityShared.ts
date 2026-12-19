import { projectLabel } from './milestones.ts';
import type { Assignment, ID, PlanState, Project, Quarter } from './types';

export const PTO_ID = '__pto__';
export const FR_ID = '__fr__';
export const UNAVAILABLE_ID = '__unavailable__';

export const isSentinel = (id: string): boolean =>
  id === PTO_ID || id === FR_ID || id === UNAVAILABLE_ID;

/** Fixed conversion: 1 engineering-month = 4 weeks. */
export const WEEKS_PER_EM = 4;

export const DEFAULT_QUARTER: Quarter = {
  engineers: 5,
  engineersNote: '',
  weeksInQuarter: 13,
  firstResponderWeeks: 0,
  weeksPerEM: WEEKS_PER_EM,
  buffers: [],
};

export type CapacityInfo = {
  /** Effective quarter (state.quarter ?? DEFAULT_QUARTER). */
  quarter: Quarter;
  /** True iff the user has actually configured a quarter (`state.quarter` is set). */
  hasConfiguredQuarter: boolean;
  /** engineers × weeksInQuarter */
  teamWeeks: number;
  /** teamWeeks − firstResponderWeeks */
  minusFR: number;
  /** Sum of buffer percentages. */
  bufferPctSum: number;
  /** 100 − bufferPctSum, clamped to >=0. */
  remainingPct: number;
  /** Engineering-months of capacity after FR + buffers. 0 if not configured. */
  capacityEM: number;
  /** What `quarter` works out to (Quarter setup's formula), even while it is
   *  still the unsaved defaults; equals `capacityEM` once configured. */
  quarterEM: number;
  /** Sum of estimateEM across non-descoped projects. */
  demandEM: number;
  /** Sum of estimateEM across descoped projects (the Descoped drawer's
   *  "EM cut" total). */
  descopedEM: number;
  /** capacityEM − demandEM. */
  gap: number;
  /** Planned eng-weeks per project, computed from non-sentinel assignments
   *  with fractional crediting for multi-project weeks. */
  plannedByProject: Record<string, number>;
  /** Planned engineering-months per project: `plannedByProject` ÷ `WEEKS_PER_EM`.
   *  Read this instead of converting weeks to EM locally. */
  plannedEMByProject: Record<string, number>;
  /** Sum of `plannedEMByProject` across non-descoped projects (the Actual
   *  capacity bar's total; same project set as `demandEM`). */
  plannedEM: number;
  /** Count of person-weeks marked as first-responder duty in the plan.
   *  Independent from `quarter.firstResponderWeeks`; the QuarterModal surfaces
   *  any mismatch so users can keep config + plan in sync. */
  frWeeksInPlan: number;
};

/** Clamps `n` to `[min, max]`; non-finite input becomes `min` (or 0). */
export function clampToRange(n: number, min?: number, max?: number): number {
  let v = Number.isFinite(n) ? n : (min ?? 0);
  if (min != null && v < min) v = min;
  if (max != null && v > max) v = max;
  return v;
}

/** Value for a number input's raw text, clamped to `[min, max]`. An emptied
 *  field returns null so callers can leave it empty mid-edit instead of
 *  saving a value below `min`. */
export function numberInputValue(raw: string, min?: number, max?: number): number | null {
  if (raw.trim() === '') return null;
  return clampToRange(Number(raw), min, max);
}

/** One-stop derivation of all capacity-related numbers from a plan state.
 *  All consumers (capacity bar, projects table, markdown export) read from this
 *  to avoid drift between subtly different formulas. */
/** Person-week keys (`personId\0weekId`) marked N/A; the chart hides their other work. */
function unavailablePersonWeeks(assignments: Assignment[]): Set<string> {
  const weeks = new Set<string>();
  for (const a of assignments) {
    if (a.projectId === UNAVAILABLE_ID) weeks.add(`${a.personId}\0${a.weekId}`);
  }
  return weeks;
}

/** Assignment-weeks per milestone of a project, skipping person-weeks marked N/A like `deriveCapacity`. */
export function milestoneWeeks(assignments: Assignment[], projectId: ID | null): Record<ID, number> {
  const counts: Record<ID, number> = {};
  if (!projectId) return counts;
  const unavailable = unavailablePersonWeeks(assignments);
  for (const a of assignments) {
    if (a.projectId !== projectId || !a.milestoneId) continue;
    if (unavailable.has(`${a.personId}\0${a.weekId}`)) continue;
    counts[a.milestoneId] = (counts[a.milestoneId] ?? 0) + 1;
  }
  return counts;
}

export function deriveCapacity(state: PlanState): CapacityInfo {
  const hasConfiguredQuarter = !!state.quarter;
  // Force weeksPerEM to the canonical value, ignoring any stale stored override.
  const quarter: Quarter = { ...(state.quarter ?? DEFAULT_QUARTER), weeksPerEM: WEEKS_PER_EM };

  // Clamp inputs so negative values saved by older plans can't add capacity.
  const teamWeeks = clampToRange(quarter.engineers || 0, 0) * clampToRange(quarter.weeksInQuarter || 0, 0);
  // First-responder duty can use up the whole team, not more.
  const minusFR = Math.max(0, teamWeeks - clampToRange(quarter.firstResponderWeeks || 0, 0));
  const bufferPctSum = (quarter.buffers || []).reduce((s, b) => s + clampToRange(b.pct || 0, 0, 100), 0);
  const remainingPct = Math.max(0, 100 - bufferPctSum);
  const quarterEM = (minusFR * (remainingPct / 100)) / WEEKS_PER_EM;
  const capacityEM = hasConfiguredQuarter ? quarterEM : 0;

  const demandEM = state.projects
    .filter(p => !p.descoped)
    .reduce((sum, p) => sum + (p.estimateEM ?? 0), 0);
  const descopedEM = state.projects
    .filter(p => p.descoped)
    .reduce((sum, p) => sum + (p.estimateEM ?? 0), 0);

  // Planned-per-project: each distinct project in a person-week gets 1/N,
  // where N is the number of distinct non-sentinel projects that person has
  // that week. Milestone slots of one project don't add extra shares.
  // A person-week marked N/A counts nothing, first-responder duty included:
  // the chart hides its other work.
  const unavailableWeeks = unavailablePersonWeeks(state.assignments);
  const projectsByPersonWeek = new Map<string, Set<string>>();
  let frWeeksInPlan = 0;
  for (const a of state.assignments) {
    const key = `${a.personId}\0${a.weekId}`;
    if (unavailableWeeks.has(key)) continue;
    if (a.projectId === FR_ID) frWeeksInPlan += 1;
    if (isSentinel(a.projectId)) continue;
    let projects = projectsByPersonWeek.get(key);
    if (!projects) projectsByPersonWeek.set(key, projects = new Set());
    projects.add(a.projectId);
  }
  const plannedByProject: Record<string, number> = {};
  for (const projects of projectsByPersonWeek.values()) {
    for (const projectId of projects) {
      plannedByProject[projectId] = (plannedByProject[projectId] ?? 0) + 1 / projects.size;
    }
  }

  const plannedEMByProject: Record<string, number> = {};
  for (const [projectId, weeks] of Object.entries(plannedByProject)) {
    plannedEMByProject[projectId] = weeks / WEEKS_PER_EM;
  }
  const plannedEM = state.projects
    .filter(p => !p.descoped)
    .reduce((sum, p) => sum + (plannedEMByProject[p.id] ?? 0), 0);

  return {
    quarter,
    hasConfiguredQuarter,
    teamWeeks,
    minusFR,
    bufferPctSum,
    remainingPct,
    capacityEM,
    quarterEM,
    demandEM,
    descopedEM,
    gap: cleanDifference(capacityEM, demandEM),
    plannedByProject,
    plannedEMByProject,
    plannedEM,
    frWeeksInPlan,
  };
}

/** Quarter setup warnings for inputs past what's possible, which `deriveCapacity`
 *  clamps to 0 capacity: buffers over 100% and first-responder weeks over the
 *  team's person-weeks. Exactly 100% (or all weeks on duty) is allowed. */
export function quarterInputWarnings(info: CapacityInfo): { buffers: string | null; firstResponder: string | null } {
  const fr = clampToRange(info.quarter.firstResponderWeeks || 0, 0);
  const teamWeeks = fmtNum(info.teamWeeks, 2);
  return {
    buffers: info.bufferPctSum > 100 ? 'Buffers add up to more than 100%, so capacity is 0' : null,
    firstResponder: fr > info.teamWeeks
      ? `More than the team's ${teamWeeks} ${teamWeeks === '1' ? 'person-week' : 'person-weeks'}, so capacity is 0`
      : null,
  };
}

/**
 * `a - b` without the binary noise the subtraction leaves, which scales with
 * the operands rather than the result: 103.93 EM of capacity minus 103.925 EM
 * of demand is 0.004999999999981…, so `fmtGap` would read "<0.01" for an exact
 * 0.005. Keeps 12 significant digits of the larger operand.
 */
export function cleanDifference(a: number, b: number): number {
  const d = a - b;
  if (!Number.isFinite(d)) return d;
  const magnitude = Math.max(Math.abs(a), Math.abs(b), 1);
  const decimals = Math.min(100, Math.max(0, 12 - Math.ceil(Math.log10(magnitude))));
  return Number(d.toFixed(decimals)) || 0;
}

/**
 * The capacity bars' gap pill: whether `total` is over or under `capacity`
 * (beyond a 0.0001 EM tolerance, and only for a configured quarter), the gap
 * as `fmtGap` text, and the pill's tooltip. Uses `cleanDifference`, so the
 * pill agrees with `deriveCapacity(...).gap` and the Markdown export.
 */
export function capacityPill(capacity: number, total: number, hasConfiguredQuarter: boolean): {
  over: boolean;
  under: boolean;
  amount: string;
  title: string;
} {
  const delta = cleanDifference(capacity, total);
  const over = hasConfiguredQuarter && delta < -0.0001;
  const under = hasConfiguredQuarter && delta > 0.0001;
  const amount = fmtGap(Math.abs(delta));
  return { over, under, amount, title: over ? `Over capacity by ${amount} EM` : `${amount} EM of capacity unplanned` };
}

/** Format an EM/week number for compact display. */
export function fmtNum(n: number, maxDecimals = 1): string {
  if (!Number.isFinite(n)) return '—';
  const f = Math.pow(10, maxDecimals);
  // Round halves away from zero so a negative gap rounds like a positive one.
  // toPrecision(12) strips binary noise first, so an exact half like 7.995
  // (stored as 7.99499…) rounds up instead of down. Twelve digits, not 15,
  // also absorb the larger error a subtraction leaves (a gap of 7.995 − 7 is
  // 0.99499999999999922…).
  const rounded = (Math.sign(n) * Math.round(Number((Math.abs(n) * f).toPrecision(12)))) / f || 0;
  if (Number.isInteger(rounded)) return `${rounded}`;
  return rounded.toString();
}

/**
 * The capacity pill's gap size: like `fmtNum(n, 2)`, but a non-zero gap that
 * would round to 0 reads "<0.01", so the pill never says "0 EM over".
 */
export function fmtGap(n: number): string {
  const abs = Math.abs(n);
  const text = fmtNum(abs, 2);
  return text === '0' && abs > 0 ? '<0.01' : text;
}

/** Hover text for a descoped project's row: its full name, plus its estimate when set. */
export function descopedTitle(p: Pick<Project, 'name' | 'estimateEM'>): string {
  const name = projectLabel(p);
  return p.estimateEM != null ? `${name} — ${fmtNum(p.estimateEM, 2)} EM` : name;
}

export function estimateEmptyMessage(hasConfiguredQuarter: boolean, hasActiveProjects: boolean): string {
  if (hasActiveProjects) {
    return hasConfiguredQuarter
      ? 'No estimates yet. Set one on a project below.'
      : 'Set up the quarter to see capacity, then estimate projects.';
  }
  return hasConfiguredQuarter
    ? 'No estimates yet. Add projects below.'
    : 'Set up the quarter to see capacity, then add projects.';
}

export type BarSegment = {
  id: string;
  name: string;
  em: number;
  color: string;
  pct: number;
  startPct: number;
  overCapacity: boolean;
};

/** Slack for floating-point sums, so estimates adding up exactly to capacity still fit. */
const FIT_TOLERANCE_EM = 0.0001;

/**
 * Index of the first project, in priority order, whose whole estimate no longer fits:
 * the running total including it exceeds `capacityEM`. Every project from there on is
 * past the fit line. -1 when everything fits or the quarter isn't configured.
 */
export function fitCutoffIndex(
  initiatives: Project[],
  emFor: (p: Project) => number,
  capacityEM: number,
  hasConfiguredQuarter: boolean,
): number {
  if (!hasConfiguredQuarter) return -1;
  let cumulative = 0;
  for (let i = 0; i < initiatives.length; i++) {
    cumulative += emFor(initiatives[i]);
    if (cumulative > capacityEM + FIT_TOLERANCE_EM) return i;
  }
  return -1;
}

export function computeSegments(
  initiatives: Project[],
  emFor: (p: Project) => number,
  max: number,
  capacityEM: number,
  hasConfiguredQuarter: boolean,
): BarSegment[] {
  const cutoff = fitCutoffIndex(initiatives, emFor, capacityEM, hasConfiguredQuarter);
  let cumulative = 0;
  return initiatives
    .map((p, index) => ({ p, index }))
    .filter(({ p }) => emFor(p) > 0)
    .map(({ p, index }) => {
      const em = emFor(p);
      const start = cumulative;
      cumulative += em;
      return {
        id: p.id,
        name: projectLabel(p),
        em,
        color: p.color,
        pct: (em / max) * 100,
        startPct: (start / max) * 100,
        overCapacity: cutoff !== -1 && index >= cutoff,
      };
    });
}

/** Horizontal padding of a capacity bar segment (`px-1.5` on both sides). */
const SEGMENT_PADDING_PX = 12;
/** A generous width for one 10 px tabular digit or the decimal point. */
const SEGMENT_CHAR_PX = 6;
/** Gap between a segment's name and its number (`gap-1.5`). */
const SEGMENT_GAP_PX = 6;
/** The least room for a name: about three characters, or two and "…". */
const SEGMENT_NAME_MIN_PX = 24;

/**
 * Which parts of a capacity bar segment's label to draw. `roomPct` is the share
 * of the bar the label may use and `barWidthPx` the bar's measured width (null
 * before it's measured). The percentage limits keep wide screens as before; the
 * pixel limits drop a number or name that would be clipped mid-glyph on a
 * narrow one, leaving the tooltip and screen-reader breakdown to name it.
 * `reservePx` is room the label gives up beside the capacity marker.
 */
export function segmentLabelParts(
  roomPct: number,
  barWidthPx: number | null,
  numberText: string,
  reservePx = 0,
): { number: boolean; name: boolean } {
  if (barWidthPx == null) return { number: false, name: false };
  const roomPx = (roomPct / 100) * barWidthPx - SEGMENT_PADDING_PX - reservePx;
  const numberPx = numberText.length * SEGMENT_CHAR_PX;
  const number = roomPct > 6 && roomPx >= numberPx;
  const name = number && roomPct > 10 && roomPx >= numberPx + SEGMENT_GAP_PX + SEGMENT_NAME_MIN_PX;
  return { number, name };
}

export function sortByPriority(active: Project[], allProjects: Project[]): Project[] {
  const order = new Map(allProjects.map((p, i) => [p.id, i]));
  return [...active].sort((a, b) => {
    const pa = a.priority ?? Number.MAX_SAFE_INTEGER;
    const pb = b.priority ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    // Tiebreak by original index so legacy projects keep their order.
    return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
  });
}

/** Non-descoped projects in the Projects panel's priority order. */
export function activeProjects(projects: Project[]): Project[] {
  return sortByPriority(projects.filter(p => !p.descoped), projects);
}

/** The priority for a project joining the bottom of the active list. */
export function nextActivePriority(projects: Project[]): number {
  return projects
    .filter(p => !p.descoped)
    .reduce((m, p) => Math.max(m, p.priority ?? 0), 0) + 1;
}

/**
 * Makes room at the bottom of the active list. Legacy plans may have unranked
 * active projects, which sort after every ranked one; rank them in their
 * current order first so a project given the returned priority lands last.
 */
function rankForBottom(projects: Project[]): { projects: Project[]; priority: number } {
  const active = projects.filter(p => !p.descoped);
  if (active.every(p => p.priority != null)) return { projects, priority: nextActivePriority(projects) };
  const ranks = new Map(sortByPriority(active, projects).map((p, i) => [p.id, i + 1]));
  return {
    projects: projects.map(p => {
      const priority = ranks.get(p.id);
      return priority === undefined || p.priority === priority ? p : { ...p, priority };
    }),
    priority: active.length + 1,
  };
}

/** Appends a new active project to the bottom of the active list with a unique priority. */
export function addProjectToList(projects: Project[], project: Project): Project[] {
  const ranked = rankForBottom(projects);
  return [...ranked.projects, { ...project, priority: ranked.priority }];
}

/** Restores a descoped project to the bottom of the active list with a unique priority. */
export function restoreProjectInList(projects: Project[], id: string): Project[] {
  const target = projects.find(p => p.id === id);
  if (!target || !target.descoped) return projects;
  const ranked = rankForBottom(projects);
  return ranked.projects.map(p => (p.id === id ? { ...p, descoped: false, priority: ranked.priority } : p));
}

/**
 * Accessible name for each buffer row: its label, or "buffer N" when the label is empty.
 * Labels shared with another row (including a "buffer N" fallback) get " (buffer N)" appended
 * until every name is unique, so each row's controls stay distinguishable.
 */
export function bufferRowNames(buffers: { label: string }[]): string[] {
  const names = buffers.map((b, i) => b.label.trim() || `buffer ${i + 1}`);
  const fallback = buffers.map(b => !b.label.trim());
  for (let round = 0; round <= buffers.length; round++) {
    const counts = new Map<string, number>();
    for (const n of names) counts.set(n.toLowerCase(), (counts.get(n.toLowerCase()) ?? 0) + 1);
    const dups = names.map((n, i) => counts.get(n.toLowerCase())! > 1 && (round > 0 || !fallback[i]));
    if (!dups.some(Boolean)) break;
    dups.forEach((d, i) => { if (d) names[i] = `${names[i]} (buffer ${i + 1})`; });
  }
  return names;
}
