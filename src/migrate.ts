import type { PlanState } from './types';
import { pruneMilestoneRefs, sanitizeMilestones } from './milestones.ts';
import { MAX_PLAN_NAME_LENGTH } from './planName.ts';

/** Migrate plan state from older schemas so old plans keep working.
 *  Convert legacy estimates to EM, leave release dates unset on older plans, and
 *  drop milestone references that no longer match a milestone of their project,
 *  and cap the title at the server's plan-name length so it matches the plans list. */
export function migrateState(raw: any): PlanState {
  if (!raw || typeof raw !== 'object') return raw;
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
        };
      })
    : raw.projects;
  const assignments = Array.isArray(raw.assignments) && Array.isArray(projects)
    ? pruneMilestoneRefs(raw.assignments, projects.filter(Boolean))
    : raw.assignments;
  const title = typeof raw.title === 'string' && raw.title.length > MAX_PLAN_NAME_LENGTH
    ? raw.title.slice(0, MAX_PLAN_NAME_LENGTH)
    : raw.title;
  return { ...raw, title, projects, assignments } as PlanState;
}
