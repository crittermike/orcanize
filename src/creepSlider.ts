export const fmtMult = (n: number) => `${Math.round(n * 100) / 100}×`;

export const BREAK_EVEN_TITLE = 'Highest creep that still hits the target';

/** The scope creep slider's `aria-valuetext`, naming the break-even when it's on the slider. */
export function creepValueText(value: number, breakEven: number | null): string {
  const text = value === 0 ? 'No new scope' : `${fmtMult(value)} the current creep rate`;
  return breakEven == null ? text : `${text} (target: up to ${fmtMult(breakEven)})`;
}
