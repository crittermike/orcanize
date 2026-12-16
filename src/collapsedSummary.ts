import { UNAVAILABLE_ID } from './capacityShared.ts';
import type { Assignment, ID } from './types.ts';

export type CollapsedAssignmentSummary = { projectId: ID; weeks: number; milestoneIds: ID[] };

// Groups a person's assignments in one iteration by project for its collapsed
// cell. Like the expanded chart, a week marked N/A shows only the N/A entry.
export const summarizeIterationAssignments = (
  assignments: Assignment[],
  personId: ID,
  iterationId: ID,
): CollapsedAssignmentSummary[] => {
  const prefix = `${iterationId}:`;
  const mine = assignments.filter(a => a.personId === personId && a.weekId.startsWith(prefix));
  const unavailableWeeks = new Set(mine.filter(a => a.projectId === UNAVAILABLE_ID).map(a => a.weekId));
  const byProject = new Map<ID, { weeks: Set<string>; milestoneIds: Set<ID> }>();
  for (const a of mine) {
    if (a.projectId !== UNAVAILABLE_ID && unavailableWeeks.has(a.weekId)) continue;
    const entry = byProject.get(a.projectId) ?? { weeks: new Set(), milestoneIds: new Set() };
    entry.weeks.add(a.weekId);
    if (a.milestoneId) entry.milestoneIds.add(a.milestoneId);
    byProject.set(a.projectId, entry);
  }
  return Array.from(byProject.entries()).map(([projectId, { weeks, milestoneIds }]) => ({
    projectId,
    weeks: weeks.size,
    milestoneIds: [...milestoneIds],
  }));
};
