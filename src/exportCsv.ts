import { FR_ID, PTO_ID, UNAVAILABLE_ID } from './capacityShared.ts';
import { addCalendarDays, milestoneLabel, projectLabel } from './milestones.ts';
import { personLabel } from './personLabel.ts';
import type { PlanState } from './types.ts';

/* CSV (RFC 4180) export of the allocation grid: one row per person, one column
 * per chart week, each cell listing that person's assignments for the week. */

const SENTINEL_LABELS: Record<string, string> = {
  [PTO_ID]: 'PTO',
  [FR_ID]: 'First responder',
  [UNAVAILABLE_ID]: 'Unavailable',
};

/** Quote a field when needed. Text a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Why `exportAllocationCsv` has nothing to export, naming what the plan is missing. */
export function noAllocationMessage(state: Pick<PlanState, 'people' | 'iterations'>): string {
  const noPeople = state.people.length === 0;
  const noIterations = state.iterations.length === 0;
  if (noPeople && !noIterations) return 'This plan has no people yet. Add a person, then download the allocation.';
  if (noIterations && !noPeople) return 'This plan has no iterations yet. Add an iteration, then download the allocation.';
  return 'This plan has no people or iterations yet. Add both, then download the allocation.';
}

/** `null` when the plan has no people or no iterations, so there is no grid to export. */
export function exportAllocationCsv(state: Pick<PlanState, 'people' | 'projects' | 'iterations' | 'assignments'>): string | null {
  if (state.people.length === 0 || state.iterations.length === 0) return null;
  const weeks = state.iterations.flatMap(it => [0, 1].map(i => ({
    id: `${it.id}:${i}`,
    startDate: addCalendarDays(it.startDate, i * 7),
  })));
  const projectsById = new Map(state.projects.map(p => [p.id, p]));

  const labelOf = (projectId: string, milestoneId?: string): string | null => {
    if (Object.prototype.hasOwnProperty.call(SENTINEL_LABELS, projectId)) return SENTINEL_LABELS[projectId];
    const project = projectsById.get(projectId);
    if (!project) return null;
    const name = projectLabel(project);
    const milestone = milestoneId ? project.milestones?.find(m => m.id === milestoneId) : undefined;
    return milestone ? `${name} · ${milestoneLabel(milestone)}` : name;
  };

  // Keyed by assignment slot, not label: distinct projects can share a name.
  const cells = new Map<string, Map<string, string>>();
  for (const a of state.assignments) {
    const label = labelOf(a.projectId, a.milestoneId);
    if (label === null) continue;
    const key = `${a.personId}\u0000${a.weekId}`;
    const slots = cells.get(key) ?? new Map<string, string>();
    const slot = `${a.projectId}\u0000${a.milestoneId ?? ''}`;
    if (!slots.has(slot)) slots.set(slot, label);
    cells.set(key, slots);
  }
  // Like the chart, an unavailable week shows only that, hiding any other work.
  const cellText = (key: string): string => {
    const slots = cells.get(key);
    if (!slots) return '';
    if ([...slots.keys()].some(k => k.startsWith(`${UNAVAILABLE_ID}\u0000`))) return SENTINEL_LABELS[UNAVAILABLE_ID];
    return [...slots.values()].join('; ');
  };

  const rows = [
    ['Person', ...weeks.map(w => w.startDate)],
    ...state.people.map(person => [
      personLabel(person),
      ...weeks.map(w => cellText(`${person.id}\u0000${w.id}`)),
    ]),
  ];
  return rows.map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}
