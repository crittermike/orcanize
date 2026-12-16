import { MAX_SLUG_LENGTH } from './slugInput.ts';

// Keep in sync with RESERVED_SLUGS in server/index.js: the server never gives a plan these slugs.
export const RESERVED_SLUGS: ReadonlySet<string> = new Set(['api', 'ws']);

// The Change URL alert for a reserved slug, or null when the slug isn't reserved.
export const reservedSlugMessage = (slug: string): string | null =>
  RESERVED_SLUGS.has(slug) ? `“${slug}” is reserved. Pick another URL.` : null;

// Letters NFKD doesn't split into a base letter plus an accent, spelled out in ASCII.
const ASCII_SPELLINGS: Record<string, string> = { ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ħ: 'h', ŧ: 't' };
// Mirrors the server's slugify.
export const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ßæøœłđðþıħŧ]/g, c => ASCII_SPELLINGS[c])
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, '') || 'plan';

// The slug the server will give a new plan with this name. Mirrors uniqueSlug: a reserved or
// taken slug gets "-2", "-3", … (cut to fit 80 characters first). `taken` holds the slugs the
// client knows exist; others can still collide, since the client can't know every slug.
export const previewSlug = (name: string, taken: ReadonlySet<string> = new Set()) => {
  const base = slugify(name);
  const isTaken = (slug: string) => RESERVED_SLUGS.has(slug) || taken.has(slug);
  if (!isTaken(base)) return base;
  for (let i = 2; ; i++) {
    const suffix = `-${i}`;
    const cand = `${base.slice(0, MAX_SLUG_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!isTaken(cand)) return cand;
  }
};
