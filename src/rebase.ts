import type { Assignment, PlanState } from './types';
import { isSentinel } from './capacityShared.ts';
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

function rebaseById(base: { id: string }[], mine: { id: string }[], theirs: { id: string }[]) {
  const byId = (list: { id: string }[]) => new Map(list.map(x => [x.id, x]));
  const b = byId(base), m = byId(mine), t = byId(theirs);
  const merged = new Map<string, unknown>();
  for (const id of new Set([...t.keys(), ...m.keys(), ...b.keys()])) {
    const v = rebaseEdit(b.get(id), m.get(id), t.get(id));
    if (v !== undefined) merged.set(id, v);
  }
  // Keep my order when I reordered the items we both had, else theirs. Items only the
  // other side has go right after their nearest earlier neighbor there, so an insert keeps
  // its place instead of moving to the end.
  const myOrder = mine.map(x => x.id).filter(id => b.has(id));
  const baseOrder = base.map(x => x.id).filter(id => m.has(id));
  const first = sameOrder(myOrder, baseOrder) ? theirs : mine;
  const second = first === mine ? theirs : mine;
  const order = first.map(x => x.id).filter(id => merged.has(id));
  const placed = new Set(order);
  let after: string | null = null;
  for (const { id } of second) {
    if (!merged.has(id)) continue;
    if (!placed.has(id)) {
      order.splice(after === null ? 0 : order.indexOf(after) + 1, 0, id);
      placed.add(id);
    }
    after = id;
  }
  return order.map(id => merged.get(id));
}

/**
 * Three-way merge of a local edit onto newer server state. `mine` was made from `base`;
 * `theirs` is what the server holds now. Parts only one side changed take that side's
 * value; arrays of `{ id }` items merge per item; where both changed a value, mine wins.
 */
export function rebaseEdit<T>(base: unknown, mine: T, theirs: unknown): T {
  if (deepEqual(mine, base)) return theirs as T;
  if (deepEqual(theirs, base)) return mine;
  if (isObject(base) && isObject(mine) && isObject(theirs)) {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = rebaseEdit(base[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out as T;
  }
  if (hasIds(base) && hasIds(mine) && hasIds(theirs)) return rebaseById(base, mine, theirs) as T;
  return mine;
}

/**
 * `rebaseEdit` for a whole plan, then drops what the merge left dangling: assignments for
 * removed people, projects or iterations, DRIs who were removed, duplicate assignments in
 * one person/week/project/milestone slot, and (via `migrateState`) milestone references
 * and week notes whose target is gone.
 */
export function rebasePlan(base: PlanState, mine: PlanState, theirs: PlanState): PlanState {
  const merged = rebaseEdit(base, mine, theirs);
  if (merged === mine || merged === theirs) return merged;
  const people = new Set(merged.people.map(p => p.id));
  const projects = new Set(merged.projects.map(p => p.id));
  const iterations = new Set(merged.iterations.map(i => i.id));
  const kept: Assignment[] = [];
  for (const a of merged.assignments) {
    if (!people.has(a.personId)) continue;
    if (!projects.has(a.projectId) && !isSentinel(a.projectId)) continue;
    if (!iterations.has(a.weekId.slice(0, a.weekId.lastIndexOf(':')))) continue;
    kept.push(a);
  }
  const fixedProjects = merged.projects.map(p =>
    p.driId && !people.has(p.driId) ? { ...p, driId: null } : p);
  const migrated = migrateState({ ...merged, projects: fixedProjects, assignments: kept });
  const assignments: Assignment[] = [];
  for (const a of migrated.assignments) {
    if (!assignments.some(x => x.weekId === a.weekId && sameSlot(x, a))) assignments.push(a);
  }
  return { ...migrated, assignments };
}
