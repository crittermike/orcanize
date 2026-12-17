import { localMidnight, type FinishForecast } from './scope.ts';

export const parseDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return localMidnight(y, m - 1, d).getTime();
};
/** Local midnight on the Monday of `ms`'s week, built from calendar fields so a day whose midnight a DST change skipped can't carry its 01:00 to the Monday. */
export const mondayOf = (ms: number) => {
  const d = new Date(ms);
  const day = d.getDay();
  return localMidnight(d.getFullYear(), d.getMonth(), d.getDate() + (day === 0 ? -6 : 1 - day)).getTime();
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
