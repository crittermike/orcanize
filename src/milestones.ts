import { isSentinel } from './capacityShared.ts';
import type { ReleaseForecast } from './scope';
import type { Assignment, ID, Milestone, PlanState, Project } from './types';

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
  const valid = new Map(projects.map(p => [p.id, new Set((p.milestones ?? []).map(m => m.id))]));
  let changed = false;
  const out = assignments.map(a => {
    if (a.milestoneId === undefined) return a;
    if (typeof a.milestoneId === 'string' && valid.get(a.projectId)?.has(a.milestoneId)) return a;
    changed = true;
    const { milestoneId: _drop, ...rest } = a;
    return rest;
  });
  return changed ? dedupeSlots(out) : assignments;
}

/** Keep the first assignment in each person/week/project/milestone slot. */
function dedupeSlots(assignments: Assignment[]): Assignment[] {
  const seen = new Set<string>();
  return assignments.filter(a => {
    const key = `${a.personId}\0${a.weekId}\0${a.projectId}\0${a.milestoneId ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
    || a.project.name.localeCompare(b.project.name)
    || (a.project.id === b.project.id ? order(a) - order(b) : a.project.id.localeCompare(b.project.id)));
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
    const end = addCalendarDays(week.startDate, 7);
    return [week.id, releases.filter(r => r.releaseDate >= week.startDate && r.releaseDate < end)];
  }));
}

/* ---------- work after ship ---------- */

export type WorkAfterShip = {
  projectId: ID;
  /** Set when the check is against a milestone's ship date. */
  milestoneId?: ID;
  releaseDate: string;
  /** Assignment-weeks in chart weeks that start after the ship date. */
  weeks: number;
  /** Start date (YYYY-MM-DD) of the last such week. */
  lastWeekStart: string;
};

/** Assignments in chart weeks that start after their project's or milestone's ship date.
 * The week containing the ship date doesn't count. Descoped projects and sentinels are skipped. */
export function workAfterShip(state: Pick<PlanState, 'projects' | 'iterations' | 'assignments'>): WorkAfterShip[] {
  const weekStart = new Map<string, string>();
  for (const it of state.iterations) {
    weekStart.set(`${it.id}:0`, it.startDate);
    weekStart.set(`${it.id}:1`, addCalendarDays(it.startDate, 7));
  }
  const byProject = new Map<ID, Assignment[]>();
  for (const a of state.assignments) {
    if (isSentinel(a.projectId) || !weekStart.has(a.weekId)) continue;
    const list = byProject.get(a.projectId);
    if (list) list.push(a);
    else byProject.set(a.projectId, [a]);
  }
  const out: WorkAfterShip[] = [];
  const check = (projectId: ID, releaseDate: string, assignments: Assignment[], milestoneId?: ID) => {
    let weeks = 0;
    let lastWeekStart = '';
    for (const a of assignments) {
      const start = weekStart.get(a.weekId)!;
      if (start <= releaseDate) continue;
      weeks++;
      if (start > lastWeekStart) lastWeekStart = start;
    }
    if (weeks) out.push({ projectId, ...(milestoneId ? { milestoneId } : {}), releaseDate, weeks, lastWeekStart });
  };
  for (const project of state.projects) {
    if (project.descoped) continue;
    const assignments = byProject.get(project.id) ?? [];
    if (project.releaseDate) check(project.id, project.releaseDate, assignments);
    for (const m of project.milestones ?? []) {
      if (m.releaseDate) check(project.id, m.releaseDate, assignments.filter(a => a.milestoneId === m.id), m.id);
    }
  }
  return out;
}

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** E.g. "Ships Mar 6 · 3 assignment-weeks planned after, last week of Mar 23". */
export function describeWorkAfterShip(w: Pick<WorkAfterShip, 'releaseDate' | 'weeks' | 'lastWeekStart'>): string {
  return `Ships ${shortDate(w.releaseDate)} · ${w.weeks} assignment-week${w.weeks === 1 ? '' : 's'} planned after, last week of ${shortDate(w.lastWeekStart)}`;
}

/** The plan with a new assignment, or the same plan when that slot is already
 * taken. A milestone that isn't one of the project's is dropped. */
export function withAssignmentAdded(
  s: PlanState,
  a: Pick<Assignment, 'personId' | 'weekId' | 'projectId' | 'milestoneId'>,
  newId: ID,
): PlanState {
  const valid = milestoneOf(s.projects.find(p => p.id === a.projectId), a.milestoneId) ? a.milestoneId : undefined;
  const next: Assignment = valid
    ? { id: newId, personId: a.personId, weekId: a.weekId, projectId: a.projectId, milestoneId: valid }
    : { id: newId, personId: a.personId, weekId: a.weekId, projectId: a.projectId };
  if (s.assignments.some(x => sameSlot(x, next))) return s;
  return { ...s, assignments: [...s.assignments, next] };
}

/** The plan with an assignment moved to another person and week (merged into an
 * existing same-slot assignment there), or the same plan when nothing moves. */
export function withAssignmentMoved(s: PlanState, assignmentId: ID, personId: ID, weekId: string): PlanState {
  const a = s.assignments.find(x => x.id === assignmentId);
  if (!a || (a.personId === personId && a.weekId === weekId)) return s;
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
