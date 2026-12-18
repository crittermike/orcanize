export const MAX_SLUG_LENGTH = 80;

/** The slug rule as **Change URL** states it in its prompt and when it rejects a slug. */
export const SLUG_RULE_MESSAGE =
  `Use lowercase letters and numbers, with single hyphens between words (not at the start or end), up to ${MAX_SLUG_LENGTH} characters.`;

// Reads a typed or pasted slug: surrounding whitespace is dropped and letters lowercased.
// Returns null when the result still isn't a valid slug.
export function parseSlugInput(raw: string): string | null {
  const slug = raw.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > MAX_SLUG_LENGTH) return null;
  return slug;
}

/** The confirmation shown and announced after **Change URL** moves the plan to `slug`. */
export function renamedUrlMessage(slug: string): string {
  return `URL changed to /${slug}`;
}

// The plan view remounts at its new slug, so the confirmation is handed over through here.
const PENDING_RENAME_MS = 10_000;
let pendingRename: { slug: string; at: number } | null = null;

/** Records that this tab just renamed its plan to `slug`, for the view mounted there to confirm. */
export function notePendingRename(slug: string, now = Date.now()): void {
  pendingRename = { slug, at: now };
}

/** Whether the plan view mounting at `slug` should confirm a rename this tab just made. */
export function hasPendingRename(slug: string, now = Date.now()): boolean {
  return !!pendingRename && pendingRename.slug === slug && now - pendingRename.at <= PENDING_RENAME_MS;
}

export function clearPendingRename(): void {
  pendingRename = null;
}
