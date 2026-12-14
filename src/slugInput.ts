export const MAX_SLUG_LENGTH = 80;

// Reads a typed or pasted slug: surrounding whitespace is dropped and letters lowercased.
// Returns null when the result still isn't a valid slug.
export function parseSlugInput(raw: string): string | null {
  const slug = raw.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > MAX_SLUG_LENGTH) return null;
  return slug;
}
