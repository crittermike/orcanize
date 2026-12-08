import type { PlanState } from './types';
import { pruneMilestoneRefs, sanitizeMilestones } from './milestones.ts';
import { MAX_PLAN_NAME_LENGTH } from './planName.ts';

/** Migrate plan state from older schemas so old plans keep working.
 *  Convert legacy estimates to EM, leave release dates unset on older plans, and
 *  drop milestone references that no longer match a milestone of their project,
 *  cap the title at the server's plan-name length so it matches the plans list,
 *  drop week notes whose iteration was removed, and clear a DRI who is no
 *  longer one of the plan's people. */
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
  return { ...raw, title, projects, assignments, weekNotes } as PlanState;
}

/** Drop notes for weeks (`<iterationId>:<n>`) whose iteration no longer exists.
 *  Returns the same object when nothing is dropped. */
function pruneWeekNotes(weekNotes: any, iterations: any): any {
  if (!weekNotes || typeof weekNotes !== 'object' || !Array.isArray(iterations)) return weekNotes;
  const ids = new Set(iterations.filter(Boolean).map((i: any) => i.id));
  const keys = Object.keys(weekNotes);
  const kept = keys.filter(k => ids.has(k.slice(0, k.lastIndexOf(':'))));
  if (kept.length === keys.length) return weekNotes;
  return Object.fromEntries(kept.map(k => [k, weekNotes[k]]));
}
