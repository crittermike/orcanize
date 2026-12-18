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

/** Text color on a project color in light mode: the palette's paired ink for
 *  a palette color; for a custom hex or rgb() color, whichever of dark or light
 *  ink contrasts more (`contrastInk`); `#1e293b` for anything else (e.g. color
 *  names). */
export function inkFor(bg: string): string {
  const m = PALETTE.find(p => p.bg.toLowerCase() === bg.toLowerCase());
  return m ? m.ink : (contrastInk(bg) ?? DARK_TEXT);
}

/** Look up the dark-mode equivalent for a chip color; falls back to the
 *  original if it isn't a known palette color. */
export function darkBgFor(bg: string): string {
  const m = PALETTE.find(p => p.bg.toLowerCase() === bg.toLowerCase());
  return m ? m.darkBg : bg;
}

/** Light text for the palette's dark-mode backgrounds. */
export const DARK_INK = '#f1f5f9';

const DARK_TEXT = '#1e293b';

function channels(color: string): number[] | null {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c);
  if (hex) {
    const h = hex[1].length <= 4 ? hex[1].replace(/./g, d => d + d) : hex[1];
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  }
  const rgb = /^rgba?\(\s*([^)]*)\)$/i.exec(c);
  if (!rgb) return null;
  const parts = rgb[1].split(/\s*[,/]\s*|\s+/).slice(0, 3);
  if (parts.length < 3) return null;
  const out = parts.map(v => {
    const m = /^(\d*\.?\d+)(%?)$/.exec(v);
    if (!m) return NaN;
    return Math.min(1, Number(m[1]) / (m[2] ? 100 : 255));
  });
  return out.some(Number.isNaN) ? null : out;
}

function luminance(color: string): number | null {
  const ch = channels(color);
  if (!ch) return null;
  const [r, g, b] = ch.map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** For a custom hex or rgb() color (alpha ignored): whichever of the dark or
 *  light ink contrasts more with it, or black or white when neither reaches
 *  4.5:1; `null` when the color can't be parsed. */
function contrastInk(bg: string): string | null {
  const l = luminance(bg);
  if (l === null) return null;
  const dark = contrast(l, luminance(DARK_TEXT)!);
  const light = contrast(l, luminance(DARK_INK)!);
  if (Math.max(dark, light) >= 4.5) return dark > light ? DARK_TEXT : DARK_INK;
  // Mid-tones (e.g. #808080) reach 4.5:1 only with pure black or white.
  return contrast(l, 0) > contrast(l, 1) ? '#000000' : '#ffffff';
}

/** Text color on a project color's dark-mode background (`darkBgFor`): light
 *  for palette colors; a custom color keeps itself in dark mode, so it gets the
 *  same ink as in light mode (`inkFor`). */
export function darkInkFor(bg: string): string {
  if (PALETTE.some(p => p.bg.toLowerCase() === bg.toLowerCase())) return DARK_INK;
  return inkFor(bg);
}

/** CSS variables for `.palette-fill`: a project color's background and ink in
 *  light mode (`--cc`, `--cc-ink`) and dark mode (`--cc-dark`, `--cc-dark-ink`),
 *  matching the chart chips' dark colors. A custom color keeps itself and its
 *  ink in dark mode, since light text may not be readable on it. */
export function fillVars(bg: string): Record<string, string> {
  return {
    '--cc': bg,
    '--cc-ink': inkFor(bg),
    '--cc-dark': darkBgFor(bg),
    '--cc-dark-ink': darkInkFor(bg),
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
