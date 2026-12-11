import type { PlanState } from './types';
import { pruneMilestoneRefs, sanitizeMilestones } from './milestones.ts';
import { MAX_PLAN_NAME_LENGTH } from './planName.ts';
import { DEFAULT_QUARTER } from './capacityShared.ts';

/** Migrate plan state from older schemas so old plans keep working.
 *  Convert legacy estimates to EM, leave release dates unset on older plans, and
 *  drop milestone references that no longer match a milestone of their project,
 *  cap the title at the server's plan-name length so it matches the plans list,
 *  drop week notes whose iteration was removed or whose text isn't a string,
 *  repair the quarter so the server accepts later edits (see `repairQuarter`),
 *  and clear a DRI who is no longer one of the plan's people. */
export function migrateState(raw: any): PlanState {
  if (!raw || typeof raw !== 'object') return raw;
  const personIds = Array.isArray(raw.people)
    ? new Set(raw.people.filter(Boolean).map((p: any) => p.id))
    : null;
  const projects = Array.isArray(raw.projects)
    ? raw.projects.map((p: any) => {
        if (!p) return p;
        return {
          ...p,
          ...(p.estimateEM == null && typeof p.estimatedWeeks === 'number'
            ? { estimateEM: p.estimatedWeeks / 4 }
            : {}),
          releaseDate: p.releaseDate || undefined,
          milestones: sanitizeMilestones(p.milestones),
          ...(p.driId && personIds && !personIds.has(p.driId) ? { driId: null } : {}),
        };
      })
    : raw.projects;
  const assignments = Array.isArray(raw.assignments) && Array.isArray(projects)
    ? pruneMilestoneRefs(raw.assignments, projects.filter(Boolean))
    : raw.assignments;
  const title = typeof raw.title === 'string' && raw.title.length > MAX_PLAN_NAME_LENGTH
    ? raw.title.slice(0, MAX_PLAN_NAME_LENGTH)
    : raw.title;
  const weekNotes = pruneWeekNotes(raw.weekNotes, raw.iterations);
  const quarter = repairQuarter(raw.quarter);
  const out = { ...raw, title, projects, assignments, weekNotes };
  if (quarter === undefined) delete out.quarter;
  else out.quarter = quarter;
  return out as PlanState;
}

const isRecord = (v: any): boolean => !!v && typeof v === 'object' && !Array.isArray(v);
const QUARTER_NUMBERS = ['engineers', 'weeksInQuarter', 'firstResponderWeeks', 'weeksPerEM'] as const;

/** Treat a quarter that isn't an object as absent, default missing or non-finite
 *  numbers, give it a `buffers` array, drop buffers without a string id and label
 *  and a finite pct, and clear buffer notes that aren't strings.
 *  Returns the same object when nothing changes. */
function repairQuarter(quarter: any): any {
  if (!isRecord(quarter)) return undefined;
  let changed = false;
  const fixed: any = { ...quarter };
  for (const key of QUARTER_NUMBERS) {
    if (!Number.isFinite(quarter[key])) { fixed[key] = DEFAULT_QUARTER[key]; changed = true; }
  }
  if (!Array.isArray(quarter.buffers)) {
    fixed.buffers = [];
    changed = true;
  } else {
    const buffers = quarter.buffers
      .filter((b: any) => isRecord(b) && typeof b.id === 'string' && typeof b.label === 'string' && Number.isFinite(b.pct))
      .map((b: any) => {
        if (b.note === undefined || typeof b.note === 'string') return b;
        const { note: _note, ...rest } = b;
        return rest;
      });
    if (buffers.length !== quarter.buffers.length || buffers.some((b: any, i: number) => b !== quarter.buffers[i])) {
      fixed.buffers = buffers;
      changed = true;
    }
  }
  return changed ? fixed : quarter;
}

/** Replace a week notes value that isn't an object with `{}`, and drop notes that aren't strings or whose week (`<iterationId>:<n>`) belongs to
 *  an iteration that no longer exists. Returns the same object when nothing is dropped. */
function pruneWeekNotes(weekNotes: any, iterations: any): any {
  if (weekNotes === undefined) return undefined;
  if (!isRecord(weekNotes)) return {};
  const ids = Array.isArray(iterations) ? new Set(iterations.filter(Boolean).map((i: any) => i.id)) : null;
  const keys = Object.keys(weekNotes);
  const kept = keys.filter(k =>
    typeof weekNotes[k] === 'string' && (!ids || ids.has(k.slice(0, k.lastIndexOf(':')))));
  if (kept.length === keys.length) return weekNotes;
  return Object.fromEntries(kept.map(k => [k, weekNotes[k]]));
}
