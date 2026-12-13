import { PTO_ID } from './capacityShared.ts';
import { sameSlot } from './milestones.ts';
import type { Assignment, ID, PlanState } from './types';

/** People who don't have Time off in this week yet. */
export function peopleMissingTimeOff(state: Pick<PlanState, 'people' | 'assignments'>, weekId: string): ID[] {
  const off = new Set<ID>();
  for (const a of state.assignments) {
    if (sameSlot(a, { personId: a.personId, weekId, projectId: PTO_ID })) off.add(a.personId);
  }
  return state.people.filter(p => !off.has(p.id)).map(p => p.id);
}

/** Adds a Time off assignment in `weekId` for everyone who doesn't have one there.
 *  Other assignments in that week are kept. Returns the same state when nothing changes. */
export function markTeamOff<S extends Pick<PlanState, 'people' | 'assignments'>>(
  state: S,
  weekId: string,
  newId: () => ID,
): S {
  const missing = peopleMissingTimeOff(state, weekId);
  if (missing.length === 0) return state;
  const added: Assignment[] = missing.map(personId => ({ id: newId(), personId, weekId, projectId: PTO_ID }));
  return { ...state, assignments: [...state.assignments, ...added] };
}
