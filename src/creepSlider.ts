/** A creep multiplier with up to two decimals; a positive one that would round to 0 reads "<0.01×". */
export function fmtMult(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return n > 0 && rounded === 0 ? '<0.01×' : `${rounded}×`;
}

/** A points-per-week rate with one decimal; a positive one that would round to 0 reads "<0.1". */
export function fmtRate(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return n > 0 && rounded === 0 ? '<0.1' : `${rounded}`;
}

export const BREAK_EVEN_TITLE = 'Highest creep that still hits the target';

/** The scope creep slider's `aria-valuetext`, naming the break-even when it's on the slider. */
export function creepValueText(value: number, breakEven: number | null): string {
  const text = value === 0 ? 'No new scope' : `${fmtMult(value)} the current creep rate`;
  return breakEven == null ? text : `${text} (target: up to ${fmtMult(breakEven)})`;
}
