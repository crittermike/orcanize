import { MAX_SLUG_LENGTH } from './slugInput.ts';

// Keep in sync with RESERVED_SLUGS in server/index.js: the server never gives a plan these slugs.
export const RESERVED_SLUGS: ReadonlySet<string> = new Set(['api', 'ws']);

// The Change URL alert for a reserved slug, or null when the slug isn't reserved.
export const reservedSlugMessage = (slug: string): string | null =>
  RESERVED_SLUGS.has(slug) ? `“${slug}” is reserved. Pick another URL.` : null;

// Mirrors the server's slugify.
export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, '') || 'plan';

// The slug the server will give a new plan with this name, ignoring collisions with
// existing plans (the client can't know every slug). Reserved slugs get "-2", like uniqueSlug.
export const previewSlug = (name: string) => {
  const slug = slugify(name);
  return RESERVED_SLUGS.has(slug) ? `${slug}-2` : slug;
};
