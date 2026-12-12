import type { PlanState } from './types';
import { rebasePlan } from './rebase.ts';

/**
 * One local undo step: the plan just before and just after this tab's edit. `lastPrev` is
 * the state the latest local update was applied to, so a repeated updater call (React
 * StrictMode) isn't mistaken for collaborators' edits.
 */
export type UndoEntry = { before: PlanState; after: PlanState; lastPrev?: PlanState };

export const startEntry = (state: PlanState): UndoEntry => ({ before: state, after: state });

/**
 * Folds a local update (`prev` → `next`) into an entry. When collaborators' edits arrived
 * since the entry's last local update, they're merged into `before` as well, so undoing the
 * entry reverts only this tab's change. Where they changed what this tab changed, or
 * removed it, their version goes into `before`.
 */
export function recordLocalEdit(entry: UndoEntry, prev: PlanState, next: PlanState): UndoEntry {
  const before = prev === entry.after || prev === entry.lastPrev
    ? entry.before
    : rebasePlan(entry.after, entry.before, prev, 'theirs');
  return { before, after: next, lastPrev: prev };
}

/**
 * Undo: reverts the entry's change on top of `current`, keeping edits others made since.
 * Where they changed or removed what the entry changed, their version stays.
 */
export const revertEntry = (entry: UndoEntry, current: PlanState): PlanState =>
  rebasePlan(entry.after, entry.before, current, 'theirs');

/** Redo: reapplies the entry's change on top of `current`, keeping edits others made since. */
export const reapplyEntry = (entry: UndoEntry, current: PlanState): PlanState =>
  rebasePlan(entry.before, entry.after, current, 'theirs');
