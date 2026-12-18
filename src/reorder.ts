import { activeProjects } from './capacityShared.ts';
import type { ID, PlanState } from './types.ts';

// Each returns the same state when the move changes nothing, so callers can skip the undo step.

export function withPersonMoved(s: PlanState, id: ID, dir: -1 | 1): PlanState {
  const idx = s.people.findIndex(p => p.id === id);
  if (idx === -1) return s;
  const newIdx = idx + dir;
  if (newIdx < 0 || newIdx >= s.people.length) return s;
  const next = [...s.people];
  [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
  return { ...s, people: next };
}

export function withProjectMovedToIndex(s: PlanState, id: ID, targetIndex: number): PlanState {
  const active = activeProjects(s.projects);
  const fromIdx = active.findIndex(p => p.id === id);
  if (fromIdx === -1) return s;
  const toIdx = Math.max(0, Math.min(active.length - 1, targetIndex));
  if (fromIdx === toIdx) return s;
  const reordered = [...active];
  const [moved] = reordered.splice(fromIdx, 1);
  reordered.splice(toIdx, 0, moved);
  const byId = new Map(reordered.map((p, i) => [p.id, { ...p, priority: i + 1 }]));
  return { ...s, projects: s.projects.map(p => byId.get(p.id) ?? p) };
}
