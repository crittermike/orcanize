import { UNAVAILABLE_ID, isSentinel } from './capacityShared.ts';
import type { ReleaseForecast } from './scope';
import type { Assignment, ID, Milestone, PlanState, Project } from './types';
import { shiftedDay } from './weeks.ts';

/* Project milestones: plannable slices of a project. An assignment may name one
 * through `milestoneId`, but it still belongs to `projectId`, so capacity (see
 * deriveCapacity) keeps counting it once, toward the project. */

export function milestoneOf(project: Project | undefined, milestoneId: ID | undefined): Milestone | undefined {
  return milestoneId ? project?.milestones?.find(m => m.id === milestoneId) : undefined;
}

/** A project's display name: "Untitled project" when its name is blank. */
export function projectLabel(p: Pick<Project, 'name'>): string {
  return p.name.trim() || 'Untitled project';
}

export function milestoneLabel(m: Pick<Milestone, 'name'>): string {
  return m.name.trim() || 'Untitled milestone';
}

/** Same person, week, project, and milestone. "No milestone" is its own slot. */
export function sameSlot(
  a: Pick<Assignment, 'personId' | 'weekId' | 'projectId' | 'milestoneId'>,
  b: Pick<Assignment, 'personId' | 'weekId' | 'projectId' | 'milestoneId'>,
): boolean {
  return a.personId === b.personId
    && a.weekId === b.weekId
    && a.projectId === b.projectId
    && (a.milestoneId ?? null) === (b.milestoneId ?? null);
}

export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A `YYYY-MM-DD` string naming a real calendar day (not `2026-13-45`). */
export function isCalendarDay(v: unknown): boolean {
  if (typeof v !== 'string' || !ISO_DAY.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  // setUTCFullYear, unlike Date.UTC, doesn't map years 0–99 to 1900–1999.
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Well-formed milestones from saved data; anything unusable is dropped. */
export function sanitizeMilestones(raw: unknown): Milestone[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<ID>();
  const out: Milestone[] = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push({
      id: m.id,
      name: typeof m.name === 'string' ? m.name : '',
      releaseDate: isCalendarDay(m.releaseDate) ? m.releaseDate : undefined,
      url: typeof m.url === 'string' && m.url ? m.url : undefined,
      ...(m.github === true ? { github: true as const } : {}),
      ...(m.github === true && m.goneFromGitHub === true ? { goneFromGitHub: true as const } : {}),
    });
  }
  return out.length ? out : undefined;
}

/** Clear milestone references that no longer point at a milestone of the assignment's project. */
export function pruneMilestoneRefs(assignments: Assignment[], projects: Project[]): Assignment[] {
  const out = clearStaleMilestoneRefs(assignments, projects);
  return out === assignments ? assignments : dedupeSlots(out);
}

/** `pruneMilestoneRefs` without the slot dedupe: the same array when every reference is valid. */
export function clearStaleMilestoneRefs(assignments: Assignment[], projects: Project[]): Assignment[] {
  const valid = new Map(projects.map(p => [p.id, new Set((p.milestones ?? []).map(m => m.id))]));
  let changed = false;
  const out = assignments.map(a => {
    if (a.milestoneId === undefined) return a;
    if (typeof a.milestoneId === 'string' && valid.get(a.projectId)?.has(a.milestoneId)) return a;
    changed = true;
    const { milestoneId: _drop, ...rest } = a;
    return rest;
  });
  return changed ? out : assignments;
}

const slotKey = (a: Assignment): string => `${a.personId}\0${a.weekId}\0${a.projectId}\0${a.milestoneId ?? ''}`;

/** Keep the first assignment with each `id` and in each slot, reserving an id and a slot only for an assignment
 *  that is kept, so dropping a repeated id doesn't also drop a later chip in that chip's slot. */
export function dedupeIdsAndSlots(assignments: Assignment[]): Assignment[] {
  const ids = new Set<string>();
  const slots = new Set<string>();
  const out = assignments.filter(a => {
    const key = slotKey(a);
    if (ids.has(a.id) || slots.has(key)) return false;
    ids.add(a.id);
    slots.add(key);
    return true;
  });
  return out.length === assignments.length ? assignments : out;
}

/** Keep the first assignment in each person/week/project/milestone slot; the same array when none repeat. */
export function dedupeSlots(assignments: Assignment[]): Assignment[] {
  const seen = new Set<string>();
  const out = assignments.filter(a => {
    const key = slotKey(a);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return out.length === assignments.length ? assignments : out;
}

/** Remove a milestone. Its assignments stay on the project, without a milestone. */
export function removeMilestone(state: PlanState, projectId: ID, milestoneId: ID): PlanState {
  const projects = state.projects.map(p => {
    if (p.id !== projectId || !p.milestones) return p;
    const milestones = p.milestones.filter(m => m.id !== milestoneId);
    return { ...p, milestones: milestones.length ? milestones : undefined };
  });
  return { ...state, projects, assignments: pruneMilestoneRefs(state.assignments, projects) };
}

/** Point an assignment at a different milestone of its project, or at none.
 *  If the person already has that exact slot that week, the assignment merges into it. */
export function setAssignmentMilestone(state: PlanState, assignmentId: ID, milestoneId: ID | undefined): PlanState {
  const a = state.assignments.find(x => x.id === assignmentId);
  if (!a || (a.milestoneId ?? undefined) === milestoneId) return state;
  const project = state.projects.find(p => p.id === a.projectId);
  if (milestoneId && !milestoneOf(project, milestoneId)) return state;
  const { milestoneId: _old, ...base } = a;
  const next: Assignment = milestoneId ? { ...base, milestoneId } : base;
  if (state.assignments.some(x => x.id !== assignmentId && sameSlot(x, next))) {
    return { ...state, assignments: state.assignments.filter(x => x.id !== assignmentId) };
  }
  return { ...state, assignments: state.assignments.map(x => (x.id === assignmentId ? next : x)) };
}

/** A project's milestones after syncing with the milestones found on its GitHub epic.
 *  - Found milestones are added, or update the linked milestone (matched by URL), keeping
 *    its id, ship date, and so its assignments. They follow GitHub's order.
 *  - Synced milestones no longer found are kept and flagged `goneFromGitHub`, so no
 *    ship date or assignment is dropped silently.
 *  - Manual milestones (not synced, URL not found) are left as they are, in place.
 *  Returns `existing` itself when nothing changed. */
export function syncGitHubMilestones(
  existing: Milestone[] | undefined,
  found: { name: string; url: string }[],
  makeId: (url: string) => ID,
): Milestone[] | undefined {
  const current = existing ?? [];
  const byUrl = new Map<string, Milestone>();
  for (const m of current) if (m.url && !byUrl.has(m.url)) byUrl.set(m.url, m);
  const seen = new Set<string>();
  const synced: Milestone[] = [];
  for (const f of found) {
    if (!f.url || seen.has(f.url)) continue;
    seen.add(f.url);
    const prev = byUrl.get(f.url);
    const { goneFromGitHub: _gone, ...base } = prev ?? { id: makeId(f.url), name: '' };
    synced.push({ ...base, name: f.name, url: f.url, github: true });
  }
  const linked = (m: Milestone) => !!m.url && seen.has(m.url) && byUrl.get(m.url) === m;
  const queue = [...synced];
  const out: Milestone[] = [];
  for (const m of current) {
    if (linked(m)) out.push(queue.shift()!);
    else if (m.github && !m.goneFromGitHub) out.push({ ...m, goneFromGitHub: true });
    else out.push(m);
  }
  out.push(...queue);
  const same = out.length === current.length && out.every((m, i) => {
    const c = current[i];
    return m.id === c.id && m.name === c.name && m.url === c.url && m.github === c.github && m.goneFromGitHub === c.goneFromGitHub;
  });
  if (same) return existing;
  return out.length ? out : undefined;
}

/* ---------- releases ---------- */

export type ScheduledRelease = {
  /** Unique across project and milestone releases. */
  key: string;
  project: Project;
  milestone?: Milestone;
  releaseDate: string;
  /** Scope forecast against the ship date, for releases linked to GitHub. */
  forecast?: ReleaseForecast;
};

/** Add whole calendar days to a YYYY-MM-DD date. Uses UTC so DST changes can't shift the day. */
export function addCalendarDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d + days);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** Ship dates of active projects and their milestones, by date. */
export function scheduledReleases(projects: Project[]): ScheduledRelease[] {
  const out: ScheduledRelease[] = [];
  for (const project of projects) {
    if (project.descoped) continue;
    const milestones = project.milestones ?? [];
    // A milestone shipping the same day already stands for the project's release.
    if (project.releaseDate && !milestones.some(m => m.releaseDate === project.releaseDate)) {
      out.push({ key: project.id, project, releaseDate: project.releaseDate });
    }
    milestones.forEach(milestone => {
      if (milestone.releaseDate) {
        out.push({ key: `${project.id}:${milestone.id}`, project, milestone, releaseDate: milestone.releaseDate });
      }
    });
  }
  const order = (r: ScheduledRelease) => (r.milestone ? (r.project.milestones ?? []).indexOf(r.milestone) : Infinity);
  return out.sort((a, b) =>
    a.releaseDate.localeCompare(b.releaseDate)
    || projectLabel(a.project).localeCompare(projectLabel(b.project))
    || (a.project.id === b.project.id ? order(a) - order(b) : a.project.id.localeCompare(b.project.id)));
}

/** Why the release calendar is empty: descoped projects' ship dates are left out of it. */
export function noReleasesMessage(projects: Project[]): string {
  const descopedDated = projects.some(p => p.descoped
    && (p.releaseDate || (p.milestones ?? []).some(m => m.releaseDate)));
  return descopedDated
    ? "No active project or milestone has a ship date. Descoped projects aren't included in the calendar."
    : "No project or milestone has a ship date yet. Set one in a project's editor, then download the calendar.";
}

/** Releases per chart week. A week runs from its Monday through the following Sunday. */
export function releasesByWeek(
  projects: Project[],
  weeks: { id: string; startDate: string }[],
  forecasts?: Map<string, ReleaseForecast>,
): Record<string, ScheduledRelease[]> {
  const releases = scheduledReleases(projects).map(r => {
    const forecast = forecasts?.get(r.key);
    return forecast ? { ...r, forecast } : r;
  });
  return Object.fromEntries(weeks.map(week => {
    // The week of 9999-12-27 ends past year 9999, so it runs to the end of time.
    const end = shiftedDay(week.startDate, 7);
    return [week.id, releases.filter(r => r.releaseDate >= week.startDate && (end === null || r.releaseDate < end))];
  }));
}

/** Whether a person and chart week (`<iterationId>:0` or `:1`) are still in the plan, so an assignment there is drawn and counted. */
export function isChartCell(s: PlanState, personId: ID, weekId: string): boolean {
  const match = /^(.*):[01]$/s.exec(weekId);
  return !!match && s.people.some(p => p.id === personId) && s.iterations.some(i => i.id === match[1]);
}

/** The plan with a new assignment, or the same plan when that slot is already
 * taken, its person, week or project is no longer in the plan (sentinels are always
 * allowed), or that person-week is marked N/A (only N/A itself may still be added there). A milestone that isn't one of the project's is dropped. */
export function withAssignmentAdded(
  s: PlanState,
  a: Pick<Assignment, 'personId' | 'weekId' | 'projectId' | 'milestoneId'>,
  newId: ID,
): PlanState {
  if (!isChartCell(s, a.personId, a.weekId)) return s;
  const project = s.projects.find(p => p.id === a.projectId);
  if (!project && !isSentinel(a.projectId)) return s;
  if (a.projectId !== UNAVAILABLE_ID && s.assignments.some(x =>
    x.projectId === UNAVAILABLE_ID && x.personId === a.personId && x.weekId === a.weekId)) return s;
  const valid = milestoneOf(project, a.milestoneId) ? a.milestoneId : undefined;
  const next: Assignment = valid
    ? { id: newId, personId: a.personId, weekId: a.weekId, projectId: a.projectId, milestoneId: valid }
    : { id: newId, personId: a.personId, weekId: a.weekId, projectId: a.projectId };
  if (s.assignments.some(x => sameSlot(x, next))) return s;
  return { ...s, assignments: [...s.assignments, next] };
}

/** The plan with an assignment moved to another person and week (merged into an
 * existing same-slot assignment there), or the same plan when nothing moves or the
 * target person or week is no longer in the plan. */
export function withAssignmentMoved(s: PlanState, assignmentId: ID, personId: ID, weekId: string): PlanState {
  const a = s.assignments.find(x => x.id === assignmentId);
  if (!a || (a.personId === personId && a.weekId === weekId) || !isChartCell(s, personId, weekId)) return s;
  const dup = s.assignments.some(x => x.id !== assignmentId && sameSlot(x, { ...a, personId, weekId }));
  if (dup) return { ...s, assignments: s.assignments.filter(x => x.id !== assignmentId) };
  return {
    ...s,
    assignments: s.assignments.map(x => (x.id === assignmentId ? { ...x, personId, weekId } : x)),
  };
}

export type PickerMatch = { project: Project; milestones: Milestone[]; projectMatched: boolean };

/** Project picker filter: matches the labels the picker shows, so blank names match "Untitled …". */
export function filterPickerProjects(projects: Project[], query: string): PickerMatch[] {
  const needle = query.trim().toLowerCase();
  return projects.flatMap((project): PickerMatch[] => {
    const milestones = project.milestones ?? [];
    if (projectLabel(project).toLowerCase().includes(needle)) return [{ project, milestones, projectMatched: true }];
    const matching = milestones.filter(m => milestoneLabel(m).toLowerCase().includes(needle));
    return matching.length ? [{ project, milestones: matching, projectMatched: false }] : [];
  });
}

export type PickerEnterChoice = { projectId: ID; milestoneId?: ID; label: string };

/** What Enter in the project picker's filter picks from its matches: the first
 * project, or that project's first matching milestone when only milestone names
 * matched. Null when nothing matched. */
export function pickerEnterChoice(matches: PickerMatch[]): PickerEnterChoice | null {
  const first = matches[0];
  if (!first) return null;
  const { project, milestones, projectMatched } = first;
  const milestone = projectMatched ? undefined : milestones[0];
  if (!milestone) return { projectId: project.id, label: projectLabel(project) };
  return { projectId: project.id, milestoneId: milestone.id, label: `${projectLabel(project)} · ${milestoneLabel(milestone)}` };
}
