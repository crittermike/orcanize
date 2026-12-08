import { addCalendarDays, milestoneLabel } from './milestones.ts';
import type { PlanState } from './types.ts';

/* CSV (RFC 4180) export of the allocation grid: one row per person, one column
 * per chart week, each cell listing that person's assignments for the week. */

const SENTINEL_LABELS: Record<string, string> = {
  __pto__: 'PTO',
  __fr__: 'First responder',
  __unavailable__: 'Unavailable',
};

/** Quote a field when needed. Text a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function exportAllocationCsv(state: Pick<PlanState, 'people' | 'projects' | 'iterations' | 'assignments'>): string {
  const weeks = state.iterations.flatMap(it => [0, 1].map(i => ({
    id: `${it.id}:${i}`,
    startDate: addCalendarDays(it.startDate, i * 7),
  })));
  const projectsById = new Map(state.projects.map(p => [p.id, p]));

  const labelOf = (projectId: string, milestoneId?: string): string | null => {
    if (projectId in SENTINEL_LABELS) return SENTINEL_LABELS[projectId];
    const project = projectsById.get(projectId);
    if (!project) return null;
    const name = project.name.trim() || 'Untitled project';
    const milestone = milestoneId ? project.milestones?.find(m => m.id === milestoneId) : undefined;
    return milestone ? `${name} – ${milestoneLabel(milestone)}` : name;
  };

  const cells = new Map<string, string[]>();
  for (const a of state.assignments) {
    const label = labelOf(a.projectId, a.milestoneId);
    if (label === null) continue;
    const key = `${a.personId}\u0000${a.weekId}`;
    const list = cells.get(key) ?? [];
    if (!list.includes(label)) list.push(label);
    cells.set(key, list);
  }

  const rows = [
    ['Person', ...weeks.map(w => w.startDate)],
    ...state.people.map(person => [
      person.name,
      ...weeks.map(w => (cells.get(`${person.id}\u0000${w.id}`) ?? []).join('; ')),
    ]),
  ];
  return rows.map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}
