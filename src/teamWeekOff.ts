import { PTO_ID } from './capacityShared.ts';
import { sameSlot } from './milestones.ts';
import type { Assignment } from './types';

type Plan = { people: { id: string }[]; assignments: Assignment[] };

/** People who don't have a Time off chip in this week yet. */
export function peopleWithoutTimeOff(state: Plan, weekId: string): string[] {
  return state.people
    .filter(p => !state.assignments.some(a => sameSlot(a, { personId: p.id, weekId, projectId: PTO_ID })))
    .map(p => p.id);
}

/** Add a Time off chip in `weekId` for everyone who lacks one; other chips are kept.
 * Returns the same state object when nobody needs one. */
export function markTeamOff<S extends Plan>(state: S, weekId: string, newId: () => string): S {
  const missing = peopleWithoutTimeOff(state, weekId);
  if (missing.length === 0) return state;
  return {
    ...state,
    assignments: [
      ...state.assignments,
      ...missing.map(personId => ({ id: newId(), personId, weekId, projectId: PTO_ID })),
    ],
  };
}
