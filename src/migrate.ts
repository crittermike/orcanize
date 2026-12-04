import type { PlanState } from './types';
import { pruneMilestoneRefs, sanitizeMilestones } from './milestones.ts';

/** Migrate plan state from older schemas so old plans keep working.
 *  Convert legacy estimates to EM, leave release dates unset on older plans, and
 *  drop milestone references that no longer match a milestone of their project. */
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
  return { ...raw, projects, assignments } as PlanState;
}
