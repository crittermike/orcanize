import type { Assignment, PlanState, Project } from './types';
import { isSentinel, sortByPriority } from './capacityShared.ts';
import { migrateState } from './migrate.ts';
import { sameSlot } from './milestones.ts';

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const hasIds = (v: unknown): v is { id: string }[] =>
  Array.isArray(v) && v.every(x => isObject(x) && typeof x.id === 'string');

/** Structural equality for JSON-like values; object key order doesn't matter. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a).filter(k => a[k] !== undefined);
    const otherKeys = Object.keys(b).filter(k => b[k] !== undefined);
    return keys.length === otherKeys.length && keys.every(k => deepEqual(a[k], b[k]));
  }
  return false;
}

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Which side wins where both changed a value. */
export type Prefer = 'mine' | 'theirs';

/**
 * Merges two edits of an ordered list of IDs. Keeps my order when I reordered the IDs we
 * both had (theirs instead when they reordered too and `prefer` is theirs), else theirs.
 * IDs only the other side has go right after their nearest earlier neighbor there, so an
 * insert keeps its place instead of moving to the end. Removed IDs stay in; filter them.
 */
function mergeOrder(base: string[], mine: string[], theirs: string[], prefer: Prefer): string[] {
  const b = new Set(base);
  const reordered = (side: string[]) => {
    const has = new Set(side);
    return !sameOrder(side.filter(id => b.has(id)), base.filter(id => has.has(id)));
  };
  const mineFirst = reordered(mine) && !(prefer === 'theirs' && reordered(theirs));
  const order = [...(mineFirst ? mine : theirs)];
  const placed = new Set(order);
  let after: string | null = null;
  for (const id of mineFirst ? theirs : mine) {
    if (!placed.has(id)) {
      order.splice(after === null ? 0 : order.indexOf(after) + 1, 0, id);
      placed.add(id);
    }
    after = id;
  }
  return order;
}

function rebaseById(base: { id: string }[], mine: { id: string }[], theirs: { id: string }[], prefer: Prefer) {
  const byId = (list: { id: string }[]) => new Map(list.map(x => [x.id, x]));
  const b = byId(base), m = byId(mine), t = byId(theirs);
  const merged = new Map<string, unknown>();
  for (const id of new Set([...t.keys(), ...m.keys(), ...b.keys()])) {
    // An item I removed stays removed, even if they changed it.
    if (b.has(id) && !m.has(id)) continue;
    const v = rebaseEdit(b.get(id), m.get(id), t.get(id), prefer);
    if (v !== undefined) merged.set(id, v);
  }
  const order = mergeOrder(base.map(x => x.id), mine.map(x => x.id), theirs.map(x => x.id), prefer)
    .filter(id => merged.has(id));
  return order.map(id => merged.get(id));
}

/**
 * Three-way merge of a local edit onto newer server state. `mine` was made from `base`;
 * `theirs` is what the server holds now. Parts only one side changed take that side's
 * value; arrays of `{ id }` items merge per item; where both changed a value, `prefer`
 * wins (mine by default). An item I removed from such an array stays removed either way.
 */
export function rebaseEdit<T>(base: unknown, mine: T, theirs: unknown, prefer: Prefer = 'mine'): T {
  if (deepEqual(mine, base)) return theirs as T;
  if (deepEqual(theirs, base)) return mine;
  if (isObject(base) && isObject(mine) && isObject(theirs)) {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = rebaseEdit(base[k], mine[k], theirs[k], prefer);
      if (v !== undefined) out[k] = v;
    }
    return out as T;
  }
  if (hasIds(base) && hasIds(mine) && hasIds(theirs)) return rebaseById(base, mine, theirs, prefer) as T;
  return prefer === 'theirs' ? theirs as T : mine;
}

// Optional containers merge per key or item, with absence treated as empty, so adding the
// first week note or milestone doesn't conflict with someone else adding another.
const withContainers = (s: PlanState): PlanState => ({
  ...s,
  weekNotes: s.weekNotes ?? {},
  quarter: { ...s.quarter, buffers: s.quarter?.buffers ?? [] } as PlanState['quarter'],
  projects: s.projects.map(p => (p.milestones ? p : { ...p, milestones: [] })),
});

const isEmpty = (v: object | undefined) =>
  v !== undefined && Object.values(v).every(x => x === undefined);

/** Drops the empty containers `withContainers` added where mine or theirs had none. */
function withoutAddedContainers(merged: PlanState, mine: PlanState, theirs: PlanState): PlanState {
  const out = { ...merged };
  if (isEmpty(out.weekNotes) && (!mine.weekNotes || !theirs.weekNotes)) delete out.weekNotes;
  const q = out.quarter;
  if (q && q.buffers?.length === 0 && isEmpty({ ...q, buffers: undefined })) delete out.quarter;
  const lacksMilestones = (list: PlanState['projects'], id: string) =>
    list.some(p => p.id === id && !p.milestones);
  out.projects = out.projects.map(p => {
    if (p.milestones?.length !== 0) return p;
    if (!lacksMilestones(mine.projects, p.id) && !lacksMilestones(theirs.projects, p.id)) return p;
    const { milestones: _empty, ...rest } = p;
    return rest;
  });
  return out;
}

const priorityRank = (s: PlanState) =>
  sortByPriority(s.projects.filter(p => !p.descoped), s.projects).map(p => p.id);

/**
 * Project order is stored as separate `priority` numbers, so merging them per project can
 * mix two reorders and duplicate ranks. When both sides changed priorities, merge the
 * ranking as one list and renumber the active projects.
 */
function mergePriorities(base: PlanState, mine: PlanState, theirs: PlanState, merged: Project[], prefer: Prefer): Project[] {
  const priorities = (s: PlanState) => new Map(s.projects.map(p => [p.id, p.priority]));
  const basePriorities = priorities(base);
  // A project added (or restored) on one side takes a rank too, so it counts as a change.
  const changed = (s: PlanState) =>
    [...priorities(s)].some(([id, v]) => !basePriorities.has(id) || basePriorities.get(id) !== v);
  if (!changed(mine) || !changed(theirs)) return merged;
  const active = new Set(merged.filter(p => !p.descoped).map(p => p.id));
  const ranks = new Map(
    mergeOrder(priorityRank(base), priorityRank(mine), priorityRank(theirs), prefer)
      .filter(id => active.has(id))
      .map((id, i) => [id, i + 1]),
  );
  return merged.map(p => {
    const priority = ranks.get(p.id);
    return priority === undefined || p.priority === priority ? p : { ...p, priority };
  });
}

/**
 * `rebaseEdit` for a whole plan, then drops what the merge left dangling: assignments for
 * removed people, projects or iterations, DRIs who were removed, duplicate assignments in
 * one person/week/project/milestone slot (keeping the `prefer` side's), milestone references
 * whose milestone is gone, and (via `migrateState`) week notes whose target is gone.
 */
export function rebasePlan(base: PlanState, mine: PlanState, theirs: PlanState, prefer: Prefer = 'mine'): PlanState {
  const filledMine = withContainers(mine), filledTheirs = withContainers(theirs);
  const filled = rebaseEdit(withContainers(base), filledMine, filledTheirs, prefer);
  if (filled === filledMine) return mine;
  if (filled === filledTheirs) return theirs;
  const merged = withoutAddedContainers(filled, mine, theirs);
  merged.projects = mergePriorities(base, mine, theirs, merged.projects, prefer);
  const people = new Set(merged.people.map(p => p.id));
  const projects = new Set(merged.projects.map(p => p.id));
  const iterations = new Set(merged.iterations.map(i => i.id));
  const milestones = new Map(merged.projects.map(p => [p.id, new Set((p.milestones ?? []).map(m => m.id))]));
  // Drop a milestone reference the merge left dangling here, not in `migrateState`, which
  // would also keep the first of any assignments that then share a slot.
  const normalize = (a: Assignment): Assignment => {
    if (a.milestoneId === undefined || milestones.get(a.projectId)?.has(a.milestoneId)) return a;
    const { milestoneId: _drop, ...rest } = a;
    return rest;
  };
  const valid = (a: Assignment) =>
    people.has(a.personId)
    && (projects.has(a.projectId) || isSentinel(a.projectId))
    && iterations.has(a.weekId.slice(0, a.weekId.lastIndexOf(':')));
  // Where both sides filled one slot, keep the assignment the `prefer` side has in that slot.
  // If the other one is somewhere else on the `prefer` side, it stays there instead.
  const preferred = new Map((prefer === 'theirs' ? theirs : mine).assignments.map(a => [a.id, normalize(a)]));
  const inPreferredSlot = (a: Assignment) => {
    const p = preferred.get(a.id);
    return p !== undefined && sameSlot(p, a);
  };
  const assignments: Assignment[] = [];
  const place = (a: Assignment, canMove: boolean) => {
    const i = assignments.findIndex(x => sameSlot(x, a));
    if (i < 0) { assignments.push(a); return; }
    let loser = a;
    if (inPreferredSlot(a) && !inPreferredSlot(assignments[i])) [loser, assignments[i]] = [assignments[i], a];
    const elsewhere = preferred.get(loser.id);
    if (canMove && elsewhere && !sameSlot(elsewhere, loser) && valid(elsewhere)) place(elsewhere, false);
  };
  for (const a of merged.assignments) if (valid(a)) place(normalize(a), true);
  const fixedProjects = merged.projects.map(p =>
    p.driId && !people.has(p.driId) ? { ...p, driId: null } : p);
  return migrateState({ ...merged, projects: fixedProjects, assignments });
}
