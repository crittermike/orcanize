import type { ID, PlanState } from './types';
import { cutName, MAX_PLAN_NAME_LENGTH, planLabel } from './planName.ts';
import { shiftedDay, weekdayOf } from './weeks.ts';

const NEXT_SUFFIX = ' (next)';

/**
 * The next quarter plan's name: `title` (or "Untitled plan", as `planLabel` shows a blank one) plus " (next)", shortening the title so the
 * suffix always fits. A title already ending in " (next)", in any case, gets just one, not a stacked suffix.
 */
export function nextQuarterName(title: string): string {
  const trimmed = title.trim().replace(/(?:\s+\(next\))+$/i, '');
  const base = cutName(planLabel(trimmed), MAX_PLAN_NAME_LENGTH - NEXT_SUFFIX.length).trimEnd();
  return `${base}${NEXT_SUFFIX}`;
}

export const NEXT_QUARTER_TOO_LATE_MESSAGE =
  "Couldn't start the next quarter: its iterations would start after the year 9999.";

/**
 * The starting state for the plan after `state`: same people, projects and quarter
 * setup; no assignments or week notes; the same number of two-week iterations
 * (new IDs, no goals) starting the Monday after the last iteration ends.
 * Null when one of those iterations would start after 9999-12-31.
 */
export function nextQuarterState(state: PlanState, title: string, newId: () => ID): PlanState | null {
  const lastStart = state.iterations.reduce<string | null>(
    (max, it) => (max == null || it.startDate > max ? it.startDate : max),
    null,
  );
  const starts: string[] = [];
  if (lastStart) {
    const afterLast = shiftedDay(lastStart, 14);
    let start = afterLast && shiftedDay(afterLast, (8 - weekdayOf(afterLast)) % 7);
    for (let i = 0; i < state.iterations.length; i++) {
      if (!start) return null;
      starts.push(start);
      start = shiftedDay(start, 14);
    }
  }
  const next: PlanState = {
    title,
    people: state.people.map(p => ({ ...p })),
    projects: state.projects.map(p => ({
      ...p,
      ...(p.milestones ? { milestones: p.milestones.map(m => ({ ...m })) } : {}),
    })),
    iterations: starts.map(startDate => ({ id: newId(), startDate })),
    assignments: [],
  };
  if (state.quarter) {
    next.quarter = { ...state.quarter, buffers: state.quarter.buffers.map(b => ({ ...b })) };
  }
  return next;
}
