/** Soft, characterful palette — paired bg + ink colors for legible chips.
 *  darkBg is the dark-mode equivalent (saturated mid-tone), paired with
 *  light text. Hand-picked so each color stays clearly distinct on a
 *  dark background. */
export const PALETTE = [
  { bg: '#fecaca', ink: '#7f1d1d', darkBg: '#7f1d1d' }, // rose
  { bg: '#fed7aa', ink: '#7c2d12', darkBg: '#9a3412' }, // orange
  { bg: '#fef3c7', ink: '#713f12', darkBg: '#854d0e' }, // amber
  { bg: '#d9f99d', ink: '#365314', darkBg: '#4d7c0f' }, // lime
  { bg: '#bbf7d0', ink: '#14532d', darkBg: '#166534' }, // green
  { bg: '#a5f3fc', ink: '#155e75', darkBg: '#155e75' }, // cyan
  { bg: '#bfdbfe', ink: '#1e3a8a', darkBg: '#1e40af' }, // blue
  { bg: '#ddd6fe', ink: '#4c1d95', darkBg: '#5b21b6' }, // violet
  { bg: '#fbcfe8', ink: '#831843', darkBg: '#9d174d' }, // pink
  { bg: '#e2e8f0', ink: '#1e293b', darkBg: '#475569' }, // slate
];
export const COLORS = PALETTE.map(p => p.bg);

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
