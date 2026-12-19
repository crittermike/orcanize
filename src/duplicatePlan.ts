import type { PlanState } from './types';
import { suffixedPlanName } from './planName.ts';

/** The copy's name: `title` plus " (copy)", within `MAX_PLAN_NAME_LENGTH`; a title already ending in " (copy)" gets just one. */
export function duplicatePlanName(title: string): string {
  return suffixedPlanName(title, 'copy');
}

/**
 * The starting state for a copy of `state` named `title`: a deep copy with the same people,
 * projects, iterations (same IDs and start dates), assignments, week notes and quarter setup,
 * so editing the copy never touches the original's objects.
 */
export function duplicatePlanState(state: PlanState, title: string): PlanState {
  return { ...(JSON.parse(JSON.stringify(state)) as PlanState), title };
}
