import type { PlanState } from './types';
import { pruneMilestoneRefs, sanitizeMilestones } from './milestones.ts';
import { MAX_PLAN_NAME_LENGTH } from './planName.ts';

/** Migrate plan state from older schemas so old plans keep working.
 *  Convert legacy estimates to EM, leave release dates unset on older plans, and
 *  drop milestone references that no longer match a milestone of their project,
 *  cap the title at the server's plan-name length so it matches the plans list,
 *  drop week notes whose iteration was removed or whose text isn't a string,
 *  give a quarter without a buffers array an empty one, and clear a DRI who is
 *  no longer one of the plan's people. */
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
  return {
    ...raw, title, projects, assignments, weekNotes,
    ...(quarter !== raw.quarter ? { quarter } : {}),
  } as PlanState;
}

/** Give a quarter a `buffers` array and drop buffer entries that aren't objects.
 *  Returns the same object when nothing changes. */
function repairQuarter(quarter: any): any {
  if (!quarter || typeof quarter !== 'object') return quarter;
  if (!Array.isArray(quarter.buffers)) return { ...quarter, buffers: [] };
  const buffers = quarter.buffers.filter((b: any) => b && typeof b === 'object' && !Array.isArray(b));
  return buffers.length === quarter.buffers.length ? quarter : { ...quarter, buffers };
}

/** Drop notes that aren't strings or whose week (`<iterationId>:<n>`) belongs to
 *  an iteration that no longer exists. Returns the same object when nothing is dropped. */
function pruneWeekNotes(weekNotes: any, iterations: any): any {
  if (!weekNotes || typeof weekNotes !== 'object') return weekNotes;
  const ids = Array.isArray(iterations) ? new Set(iterations.filter(Boolean).map((i: any) => i.id)) : null;
  const keys = Object.keys(weekNotes);
  const kept = keys.filter(k =>
    typeof weekNotes[k] === 'string' && (!ids || ids.has(k.slice(0, k.lastIndexOf(':')))));
  if (kept.length === keys.length) return weekNotes;
  return Object.fromEntries(kept.map(k => [k, weekNotes[k]]));
}
