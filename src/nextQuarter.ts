import type { ID, PlanState } from './types';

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
