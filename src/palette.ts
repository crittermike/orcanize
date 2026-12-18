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
 *  ink contrasts more (`contrastInk`, a translucent color composited on the
 *  white light-mode surface); `#1e293b` for anything else (e.g. color names). */
export function inkFor(bg: string): string {
  const m = PALETTE.find(p => p.bg.toLowerCase() === bg.toLowerCase());
  return m ? m.ink : (contrastInk(bg, LIGHT_SURFACE) ?? DARK_TEXT);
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

/** The page surfaces a project color is drawn on (`--surface` in styles.css),
 *  under which a translucent custom color is composited. */
const LIGHT_SURFACE = [1, 1, 1];
const DARK_SURFACE = [0x1e / 255, 0x29 / 255, 0x3b / 255];

/** A color's red, green, blue and alpha, each 0–1, or `null` if it isn't a
 *  hex or rgb() color. */
function channels(color: string): number[] | null {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c);
  if (hex) {
    const h = hex[1].length <= 4 ? hex[1].replace(/./g, d => d + d) : hex[1];
    const out = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
    return [...out, h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  const rgb = /^rgba?\(\s*([^)]*)\)$/i.exec(c);
  if (!rgb) return null;
  const parts = rgb[1].trim().split(/\s*[,/]\s*|\s+/);
  if (parts.length < 3 || parts.length > 4) return null;
  const out = parts.map((v, i) => {
    const m = /^(\d*\.?\d+)(%?)$/.exec(v);
    if (!m) return NaN;
    return Math.min(1, Number(m[1]) / (m[2] ? 100 : i === 3 ? 1 : 255));
  });
  if (out.some(Number.isNaN)) return null;
  return out.length === 3 ? [...out, 1] : out;
}

/** Relative luminance of a color as drawn on `surface` (its alpha composited
 *  over that surface's red, green and blue). */
function luminance(color: string, surface: number[] = LIGHT_SURFACE): number | null {
  const ch = channels(color);
  if (!ch) return null;
  const a = ch[3];
  const [r, g, b] = ch.slice(0, 3)
    .map((c, i) => c * a + surface[i] * (1 - a))
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** For a custom hex or rgb() color drawn on `surface`: whichever of the dark
 *  or light ink contrasts more with it, or black or white when neither reaches
 *  4.5:1; `null` when the color can't be parsed. */
function contrastInk(bg: string, surface: number[]): string | null {
  const l = luminance(bg, surface);
  if (l === null) return null;
  const dark = contrast(l, luminance(DARK_TEXT)!);
  const light = contrast(l, luminance(DARK_INK)!);
  if (Math.max(dark, light) >= 4.5) return dark > light ? DARK_TEXT : DARK_INK;
  // Mid-tones (e.g. #808080) reach 4.5:1 only with pure black or white.
  return contrast(l, 0) > contrast(l, 1) ? '#000000' : '#ffffff';
}

/** Text color on a project color's dark-mode background (`darkBgFor`): light
 *  for palette colors; a custom color keeps itself in dark mode, so it gets
 *  whichever ink contrasts more, like `inkFor`, with a translucent color
 *  composited on the dark-mode surface instead. */
export function darkInkFor(bg: string): string {
  if (PALETTE.some(p => p.bg.toLowerCase() === bg.toLowerCase())) return DARK_INK;
  return contrastInk(bg, DARK_SURFACE) ?? DARK_TEXT;
}

/** The over-capacity stripe tint for `.palette-fill-over` under `ink`:
 *  darkening stripes under light text, lightening ones under dark text, so the
 *  stripes never lower the text's contrast. */
function stripeFor(ink: string): string {
  const l = luminance(ink);
  return l !== null && l > 0.5 ? 'rgb(0 0 0 / 0.3)' : 'rgb(255 255 255 / 0.6)';
}

/** CSS variables for `.palette-fill`: a project color's background and ink in
 *  light mode (`--cc`, `--cc-ink`) and dark mode (`--cc-dark`, `--cc-dark-ink`),
 *  matching the chart chips' dark colors, plus `.palette-fill-over`'s stripe
 *  tint for each (`--cc-stripe`, `--cc-dark-stripe`). A custom color keeps
 *  itself in dark mode, with its own contrasting ink. */
export function fillVars(bg: string): Record<string, string> {
  const ink = inkFor(bg);
  const darkInk = darkInkFor(bg);
  return {
    '--cc': bg,
    '--cc-ink': ink,
    '--cc-dark': darkBgFor(bg),
    '--cc-dark-ink': darkInk,
    '--cc-stripe': stripeFor(ink),
    '--cc-dark-stripe': stripeFor(darkInk),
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
