import { localMidnight, mondayOf, type FinishForecast } from './scope.ts';

export { mondayOf };

export const parseDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return localMidnight(y, m - 1, d).getTime();
};
export const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** "Mar 30": the Monday of the week containing a `YYYY-MM-DD` day. */
export const weekOf = (date: string) => fmtDay(mondayOf(parseDay(date)));

/** "Mar 30–Apr 13", or "Mar 2–16" when both weeks start in the same month. */
function weekSpan(from: string, to: string): string {
  const a = new Date(mondayOf(parseDay(from)));
  const b = new Date(mondayOf(parseDay(to)));
  if (a.getTime() === b.getTime()) return fmtDay(a.getTime());
  const sameMonth = a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
  return `${fmtDay(a.getTime())}–${sameMonth ? b.getDate() : fmtDay(b.getTime())}`;
}

/**
 * The scope milestone table's Finish cell for a started milestone, worded like the forecast
 * line under the chart: "1 year+" past the projection horizon, and a trailing "+" when some
 * scenario doesn't finish (or finishes more than a year out).
 */
export function finishCellText(f: FinishForecast): string {
  if (!f.isRange) return f.central?.date ? weekOf(f.central.date) : f.central ? '1 year+' : 'Not finishing';
  if (!f.fastest) return 'Not finishing';
  if (!f.fastest.date) return '1 year+';
  if (!f.slowest?.date) return `${weekOf(f.fastest.date)}+`;
  return weekSpan(f.fastest.date, f.slowest.date);
}

const roundWeeks = (w: number) => Math.max(1, Math.round(w));

/**
 * A not-started milestone's forecast length: "5–6 wks" / "5–6 weeks", "3+ wks" when some
 * scenario doesn't finish, and a single value pluralized like "1 wk" / "1 week".
 */
export function weekRange(f: FinishForecast, unit: 'wk' | 'week'): string {
  const lo = f.fastest ? roundWeeks(f.fastest.weeks) : null;
  const hi = f.slowest ? roundWeeks(f.slowest.weeks) : null;
  if (lo == null) return '—';
  if (hi == null) return `${lo}+ ${unit}s`;
  if (lo === hi) return `${lo} ${unit}${lo === 1 ? '' : 's'}`;
  return `${lo}–${hi} ${unit}s`;
}
