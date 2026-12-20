import { planLabel } from './planName.ts';

/** The Delete plan… prompt: what it removes, and the slug to type to confirm. */
export function deletePlanPrompt(slug: string): string {
  return 'Delete this plan for everyone with the link? This can\'t be undone.\n\n' +
    `Type the plan's URL, ${slug}, to delete it.`;
}

/** Whether the prompt's answer confirms deleting the plan at `slug`. Cancel (null) never does. */
export function confirmsDelete(input: string | null, slug: string): boolean {
  return input !== null && input.trim().toLowerCase() === slug;
}

/** The alert after a typed answer that doesn't match the slug. */
export function deleteMismatchMessage(slug: string): string {
  return `That doesn't match ${slug}, so the plan wasn't deleted.`;
}

export type DeletePlanError = 'auth_required' | 'changed' | 'unknown';

/** The alert when deleting the plan fails. */
export function deletePlanErrorMessage(error: DeletePlanError): string {
  if (error === 'auth_required') return 'Couldn\'t delete the plan: its password has changed. Reload the page and unlock it again.';
  if (error === 'changed') return 'Couldn\'t delete the plan: its URL changed or another plan took it, so nothing was deleted. Reload the page and try again.';
  return 'Couldn\'t delete the plan. Check your connection and try again.';
}

/** The confirmation Home shows and announces after this tab deleted a plan named `name`. */
export function deletedPlanMessage(name: string): string {
  return `Deleted ${planLabel(name)}`;
}

// The plan view navigates Home after deleting, so its confirmation is handed over through here.
const PENDING_DELETION_MS = 10_000;
let pendingDeletion: { message: string; at: number } | null = null;

/** Records that this tab just deleted a plan named `name`, for Home to confirm once. */
export function notePendingDeletion(name: string, now = Date.now()): void {
  pendingDeletion = { message: deletedPlanMessage(name), at: now };
}

/** The confirmation Home should show on mounting, if this tab just deleted a plan. */
export function pendingDeletionMessage(now = Date.now()): string | null {
  if (!pendingDeletion || now - pendingDeletion.at > PENDING_DELETION_MS) return null;
  return pendingDeletion.message;
}

export function clearPendingDeletion(): void {
  pendingDeletion = null;
}
