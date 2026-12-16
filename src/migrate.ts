import type { PlanState } from './types';
import { clearStaleMilestoneRefs, dedupeIdsAndSlots, isCalendarDay, sanitizeMilestones } from './milestones.ts';
import { cutName, MAX_PLAN_NAME_LENGTH } from './planName.ts';
import { DEFAULT_QUARTER, isSentinel } from './capacityShared.ts';
import { COLORS } from './palette.ts';

/** Migrate plan state from older schemas so old plans keep working.
 *  Convert legacy `estimatedWeeks` to EM (and remove it, so a dropped estimate
 *  can't come back on a later read), drop estimates that aren't finite, non-negative numbers
 *  (a negative one would cancel other projects' demand) and
 *  release dates that aren't `YYYY-MM-DD` strings (older plans have none),
 *  drop a project `url` or `notes` and an iteration `goal` that isn't a string
 *  (the UI would crash on them), drop a project `priority` that isn't a finite
 *  number (the project becomes unranked) and a `descoped` that isn't a boolean, drop iterations whose `startDate` isn't a real
 *  `YYYY-MM-DD` day (the planner's date math throws on it),
 *  drop assignments whose week belongs to no kept iteration or isn't the iteration's week `:0` or `:1`,
 *  drop assignments whose person isn't one of the plan's people or whose project is neither one of its projects
 *  nor a sentinel (the chart hides these and assignments for missing weeks, but capacity would still count them),
 *  and drop milestone references that no longer match a milestone of their project,
 *  replace a title that isn't a string with an empty one and cap the title at the server's plan-name length so it matches the plans list,
 *  drop week notes whose iteration was removed, whose week suffix isn't `:0` or `:1` or whose text isn't a string,
 *  repair the quarter so the server accepts later edits (see `repairQuarter`),
 *  and clear a DRI who is no longer one of the plan's people.
 *  Like the server's `isPlanState`, drop people, projects and iterations that aren't objects with a string `id`,
 *  keep only the first person, project, iteration and assignment with each `id` (every consumer keys on it;
 *  two chips sharing an `id` would be removed or moved together),
 *  drop projects whose `id` is a sentinel (`isSentinel`; their estimate would count but their assignments,
 *  which are kept as sentinel work, never would),
 *  and assignments without string `id`, `personId`, `weekId` and `projectId`, give a person or project without
 *  a string `name` an empty one and a project without a string `color` the first palette color
 *  (plans saved before the server checked these would otherwise crash the planner).
 *  Unchanged projects, and the `projects` array when none changed, are returned as they were. */
export function migrateState(raw: any): PlanState {
  if (!raw || typeof raw !== 'object') return raw;
  const people = Array.isArray(raw.people)
    ? keepChanged(raw.people, firstOfEachId(raw.people.filter(hasId)).map((p: any) => typeof p.name === 'string' ? p : { ...p, name: '' }))
    : raw.people;
  const personIds = Array.isArray(people)
    ? new Set(people.map((p: any) => p.id))
    : null;
  const projects = Array.isArray(raw.projects)
    ? keepChanged(raw.projects, firstOfEachId(raw.projects.filter((p: any) => hasId(p) && !isSentinel(p.id))).map((p: any) => {
        const { estimatedWeeks: _legacyWeeks, ...rest } = p;
        if (rest.url !== undefined && typeof rest.url !== 'string') delete rest.url;
        if (rest.notes !== undefined && typeof rest.notes !== 'string') delete rest.notes;
        if ('priority' in rest && !Number.isFinite(rest.priority)) delete rest.priority;
        if ('descoped' in rest && typeof rest.descoped !== 'boolean') delete rest.descoped;
        const estimateEM = isEstimate(p.estimateEM)
          ? p.estimateEM
          : p.estimateEM == null && isEstimate(p.estimatedWeeks)
            ? p.estimatedWeeks / 4
            : undefined;
        const milestones = sanitizeMilestones(p.milestones);
        const fixed = {
          ...rest,
          name: typeof p.name === 'string' ? p.name : '',
          color: typeof p.color === 'string' ? p.color : COLORS[0],
          estimateEM,
          releaseDate: isCalendarDay(p.releaseDate) ? p.releaseDate : undefined,
          milestones: sameMilestones(p.milestones, milestones) ? p.milestones : milestones,
          ...(p.driId && personIds && !personIds.has(p.driId) ? { driId: null } : {}),
        };
        return shallowSame(p, fixed) ? p : fixed;
      }))
    : raw.projects;
  const title = typeof raw.title !== 'string'
    ? ''
    : raw.title.length > MAX_PLAN_NAME_LENGTH
      ? cutName(raw.title, MAX_PLAN_NAME_LENGTH)
      : raw.title;
  const iterations = Array.isArray(raw.iterations)
    ? keepChanged(raw.iterations, firstOfEachId(raw.iterations.filter((it: any) => hasId(it) && isCalendarDay(it.startDate))).map((it: any) => {
        if (it.goal === undefined || typeof it.goal === 'string') return it;
        const { goal: _goal, ...rest } = it;
        return rest;
      }))
    : raw.iterations;
  const keptIterationIds = Array.isArray(iterations) ? new Set(iterations.map((it: any) => it.id)) : null;
  const projectIds = Array.isArray(projects) ? new Set(projects.map((p: any) => p.id)) : null;
  const keptAssignments = Array.isArray(raw.assignments)
    ? raw.assignments.filter((a: any) =>
        hasStrings(a, ['id', 'personId', 'weekId', 'projectId'])
        && (!keptIterationIds || keptIterationIds.has(weekIterationId(a.weekId)))
        && (!personIds || personIds.has(a.personId))
        && (!projectIds || projectIds.has(a.projectId) || isSentinel(a.projectId)))
    : raw.assignments;
  const prunedAssignments = Array.isArray(keptAssignments) && Array.isArray(projects)
    ? clearStaleMilestoneRefs(keptAssignments, projects)
    : keptAssignments;
  const assignments = Array.isArray(prunedAssignments)
    ? keepChanged(raw.assignments, dedupeIdsAndSlots(prunedAssignments))
    : prunedAssignments;
  const weekNotes = pruneWeekNotes(raw.weekNotes, iterations);
  const quarter = repairQuarter(raw.quarter);
  const out = { ...raw, title, people, projects, iterations, assignments, weekNotes };
  if (quarter === undefined) delete out.quarter;
  else out.quarter = quarter;
  return out as PlanState;
}

/** The iteration id of a chart week (`<iterationId>:0` or `:1`), or `null` for any other suffix, which no chart week has. */
function weekIterationId(weekId: string): string | null {
  const match = /^(.*):[01]$/s.exec(weekId);
  return match ? match[1] : null;
}

const isRecord = (v: any): boolean => !!v && typeof v === 'object' && !Array.isArray(v);
const hasStrings = (v: any, keys: string[]): boolean => isRecord(v) && keys.every(k => typeof v[k] === 'string');
const hasId = (v: any): boolean => hasStrings(v, ['id']);
/** The first item with each `id`, so a repeated person, project, iteration, assignment or buffer can't draw twice or count twice. */
const firstOfEachId = (items: any[]): any[] => {
  const seen = new Set<string>();
  return items.filter(v => !seen.has(v.id) && !!seen.add(v.id));
};
/** Whether two objects hold the same values under every key, counting an absent key as `undefined`. */
const shallowSame = (a: any, b: any): boolean =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => a[k] === b[k]);
/** Whether sanitizing milestones changed nothing, so an unchanged project can keep its own milestones array. */
const sameMilestones = (orig: any, next: any[] | undefined): boolean =>
  Array.isArray(orig) && !!next && orig.length === next.length && next.every((m, i) => shallowSame(orig[i], m));
/** The original array when nothing was dropped or replaced, so unchanged plans keep their arrays. */
const keepChanged = (orig: any[], next: any[]): any[] =>
  next.length === orig.length && next.every((v, i) => v === orig[i]) ? orig : next;

const QUARTER_NUMBERS = ['engineers', 'weeksInQuarter', 'firstResponderWeeks', 'weeksPerEM'] as const;
/** Quarter numbers that can't be negative; `deriveCapacity` already clamps them the same way. */
const NON_NEGATIVE_QUARTER_NUMBERS = ['engineers', 'weeksInQuarter', 'firstResponderWeeks'] as const;

/** Treat a quarter that isn't an object as absent, default missing or non-finite
 *  numbers, raise negative engineers / weeks / first-responder weeks to 0, give it a
 *  `buffers` array, drop buffers without a string id and label and a finite pct, keep only
 *  the first buffer with each id, clamp buffer pct to 0-100, and clear an engineers note or buffer notes that aren't strings.
 *  Returns the same object when nothing changes. */
function repairQuarter(quarter: any): any {
  if (!isRecord(quarter)) return undefined;
  let changed = false;
  const fixed: any = { ...quarter };
  for (const key of QUARTER_NUMBERS) {
    if (!Number.isFinite(quarter[key])) { fixed[key] = DEFAULT_QUARTER[key]; changed = true; }
  }
  for (const key of NON_NEGATIVE_QUARTER_NUMBERS) {
    if (fixed[key] < 0) { fixed[key] = 0; changed = true; }
  }
  if (quarter.engineersNote !== undefined && typeof quarter.engineersNote !== 'string') {
    delete fixed.engineersNote;
    changed = true;
  }
  if (!Array.isArray(quarter.buffers)) {
    fixed.buffers = [];
    changed = true;
  } else {
    const buffers = firstOfEachId(quarter.buffers
      .filter((b: any) => isRecord(b) && typeof b.id === 'string' && typeof b.label === 'string' && Number.isFinite(b.pct)))
      .map((b: any) => {
        const pct = Math.min(100, Math.max(0, b.pct));
        const badNote = b.note !== undefined && typeof b.note !== 'string';
        if (pct === b.pct && !badNote) return b;
        const fixedBuffer = { ...b, pct };
        if (badNote) delete fixedBuffer.note;
        return fixedBuffer;
      });
    if (buffers.length !== quarter.buffers.length || buffers.some((b: any, i: number) => b !== quarter.buffers[i])) {
      fixed.buffers = buffers;
      changed = true;
    }
  }
  return changed ? fixed : quarter;
}

/** Replace a week notes value that isn't an object with `{}`, and drop notes that aren't strings or whose week isn't
 *  `<iterationId>:0` or `:1` of an iteration that still exists. Returns the same object when nothing is dropped. */
function pruneWeekNotes(weekNotes: any, iterations: any): any {
  if (weekNotes === undefined) return undefined;
  if (!isRecord(weekNotes)) return {};
  const ids = Array.isArray(iterations) ? new Set(iterations.filter(Boolean).map((i: any) => i.id)) : null;
  const keys = Object.keys(weekNotes);
  const kept = keys.filter(k =>
    typeof weekNotes[k] === 'string' && (!ids || ids.has(weekIterationId(k))));
  if (kept.length === keys.length) return weekNotes;
  return Object.fromEntries(kept.map(k => [k, weekNotes[k]]));
}

function isEstimate(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}
