import type { ID, PlanState } from './types';
import { cutName, MAX_PLAN_NAME_LENGTH } from './planName.ts';

const NEXT_SUFFIX = ' (next)';

/** The next quarter plan's name: `title` (or "Plan") plus " (next)", shortening the title so the suffix always fits. */
export function nextQuarterName(title: string): string {
  const base = cutName(title.trim() || 'Plan', MAX_PLAN_NAME_LENGTH - NEXT_SUFFIX.length).trimEnd();
  return `${base}${NEXT_SUFFIX}`;
}

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The first Monday on or after `iso`, by calendar days. */
function mondayOnOrAfter(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDaysISO(iso, (8 - day) % 7);
}

/**
 * The starting state for the plan after `state`: same people, projects and quarter
 * setup; no assignments or week notes; the same number of two-week iterations
 * (new IDs, no goals) starting the Monday after the last iteration ends.
 */
export function nextQuarterState(state: PlanState, title: string, newId: () => ID): PlanState {
  const lastStart = state.iterations.reduce<string | null>(
    (max, it) => (max == null || it.startDate > max ? it.startDate : max),
    null,
  );
  const firstStart = lastStart ? mondayOnOrAfter(addDaysISO(lastStart, 14)) : null;
  const next: PlanState = {
    title,
    people: state.people.map(p => ({ ...p })),
    projects: state.projects.map(p => ({
      ...p,
      ...(p.milestones ? { milestones: p.milestones.map(m => ({ ...m })) } : {}),
    })),
    iterations: firstStart
      ? state.iterations.map((_, i) => ({ id: newId(), startDate: addDaysISO(firstStart, i * 14) }))
      : [],
    assignments: [],
  };
  if (state.quarter) {
    next.quarter = { ...state.quarter, buffers: state.quarter.buffers.map(b => ({ ...b })) };
  }
  return next;
}
