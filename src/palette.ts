/** Soft, characterful palette — paired bg + ink colors for legible chips.
 *  darkBg is the dark-mode equivalent (saturated mid-tone), paired with
 *  light text. Hand-picked so each color stays clearly distinct on a
 *  dark background. */
export const PALETTE = [
  { name: 'rose', bg: '#fecaca', ink: '#7f1d1d', darkBg: '#7f1d1d' },
  { name: 'orange', bg: '#fed7aa', ink: '#7c2d12', darkBg: '#9a3412' },
  { name: 'amber', bg: '#fef3c7', ink: '#713f12', darkBg: '#854d0e' },
  { name: 'lime', bg: '#d9f99d', ink: '#365314', darkBg: '#4d7c0f' },
  { name: 'green', bg: '#bbf7d0', ink: '#14532d', darkBg: '#166534' },
  { name: 'cyan', bg: '#a5f3fc', ink: '#155e75', darkBg: '#155e75' },
  { name: 'blue', bg: '#bfdbfe', ink: '#1e3a8a', darkBg: '#1e40af' },
  { name: 'violet', bg: '#ddd6fe', ink: '#4c1d95', darkBg: '#5b21b6' },
  { name: 'pink', bg: '#fbcfe8', ink: '#831843', darkBg: '#9d174d' },
  { name: 'slate', bg: '#e2e8f0', ink: '#1e293b', darkBg: '#475569' },
];
export const COLORS = PALETTE.map(p => p.bg);

/** The palette name of a chip color (for accessible names), or 'custom'. */
export function colorName(bg: string): string {
  const m = PALETTE.find(p => p.bg.toLowerCase() === bg.toLowerCase());
  return m ? m.name : 'custom';
}

/** Find a sensible ink (text) color for a given chip bg. */
export function inkFor(bg: string): string {
  const m = PALETTE.find(p => p.bg.toLowerCase() === bg.toLowerCase());
  return m ? m.ink : '#1e293b';
}

/** Look up the dark-mode equivalent for a chip color; falls back to the
 *  original if it isn't a known palette color. */
export function darkBgFor(bg: string): string {
  const m = PALETTE.find(p => p.bg.toLowerCase() === bg.toLowerCase());
  return m ? m.darkBg : bg;
}

/** Light text for the palette's dark-mode backgrounds. */
export const DARK_INK = '#f1f5f9';

/** CSS variables for `.palette-fill`: a project color's background and ink in
 *  light mode (`--cc`, `--cc-ink`) and dark mode (`--cc-dark`, `--cc-dark-ink`),
 *  matching the chart chips' dark colors. A custom color keeps itself and its
 *  ink in dark mode, since light text may not be readable on it. */
export function fillVars(bg: string): Record<string, string> {
  const known = PALETTE.some(p => p.bg.toLowerCase() === bg.toLowerCase());
  return {
    '--cc': bg,
    '--cc-ink': inkFor(bg),
    '--cc-dark': darkBgFor(bg),
    '--cc-dark-ink': known ? DARK_INK : inkFor(bg),
  };
}

/** The color for a new project: the first palette color no project uses,
 *  else the least-used one (ties go to palette order). Custom colors
 *  don't count toward any palette color. */
export function nextProjectColor(projects: readonly { color: string }[]): string {
  const counts = COLORS.map(() => 0);
  for (const p of projects) {
    const i = COLORS.findIndex(c => c.toLowerCase() === p.color.toLowerCase());
    if (i >= 0) counts[i]++;
  }
  let best = 0;
  for (let i = 1; i < counts.length; i++) if (counts[i] < counts[best]) best = i;
  return COLORS[best];
}
