import { isCalendarDay } from './milestones.ts';
import { fmtReleaseDate } from './releaseDate.ts';

export const UNDO_TOAST_MS = 6000;

export type UndoToast<S> = { id: number; message: string; checkpoint: S };

// The toast's Undo is only safe while its checkpoint is still the newest undo entry;
// otherwise it would revert a later, unrelated edit.
export function canUndoToast<S>(stack: readonly S[], toast: UndoToast<S> | null): boolean {
  return toast != null && stack.length > 0 && stack[stack.length - 1] === toast.checkpoint;
}

// Names a removed person or project in a toast; blank names would leave "Removed " dangling.
export function toastName(name: string | undefined, fallback: string): string {
  return name?.trim() || fallback;
}

// Toast for a removed Quarter setup buffer row; a blank label just says "Removed buffer".
export function removedBufferMessage(label: string | undefined): string {
  const name = toastName(label, '');
  return name ? `Removed buffer "${name}"` : 'Removed buffer';
}

// Toast for a removed project milestone; says "milestone" so "Removed M1" isn't read as a person or project.
export function removedMilestoneMessage(name: string | undefined): string {
  const label = toastName(name, '');
  return label ? `Removed milestone "${label}"` : 'Removed milestone';
}

// Toast for a removed iteration, numbered like its Remove button (1-based position before removal).
export function removedIterationMessage(iterations: readonly { id: string }[], iterationId: string): string {
  const idx = iterations.findIndex(it => it.id === iterationId);
  return idx < 0 ? 'Removed iteration' : `Removed iteration ${idx + 1}`;
}

// Toast for a duplicated iteration: the copy is appended last, so it says where it went.
export function duplicatedIterationMessage(iterations: readonly { id: string }[], sourceId: string): string {
  const idx = iterations.findIndex(it => it.id === sourceId);
  const copy = iterations.length + 1;
  return idx < 0 ? `Duplicated iteration as iteration ${copy}` : `Duplicated iteration ${idx + 1} as iteration ${copy}`;
}

// Toast for an iteration added before the first one: it takes number 1 and usually lands
// out of view, so say when it starts (with the year
// when it isn't `now`'s, like ship dates). `startDate` is the new iteration's YYYY-MM-DD.
export function addedPastIterationMessage(startDate: string, now: Date = new Date()): string {
  if (!isCalendarDay(startDate)) return 'Added iteration 1';
  return `Added iteration 1 (starts ${fmtReleaseDate(startDate, now)})`;
}
