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

export type DeletePlanError = 'auth_required' | 'unknown';

/** The alert when deleting the plan fails. */
export function deletePlanErrorMessage(error: DeletePlanError): string {
  return error === 'auth_required'
    ? 'Couldn\'t delete the plan: its password has changed. Reload the page and unlock it again.'
    : 'Couldn\'t delete the plan. Check your connection and try again.';
}
