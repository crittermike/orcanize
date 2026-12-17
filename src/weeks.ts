import { isCalendarDay } from './milestones.ts';

/** The id of the week that contains `todayISO` (`YYYY-MM-DD`), or null. A week
 *  covers seven calendar days from its start date. Uses calendar-day
 *  arithmetic so DST can't shift the boundary. */
export function currentWeekId(weeks: { id: string; startDate: string }[], todayISO: string): string | null {
  for (const w of weeks) {
    if (todayISO < w.startDate) continue;
    const end = shiftedDay(w.startDate, 7);
    // The week of 9999-12-27 ends past year 9999, so it runs to the end of time.
    if (end === null ? isCalendarDay(w.startDate) : todayISO < end) return w.id;
  }
  return null;
}

/** `iso` (`YYYY-MM-DD`) moved by `days` calendar days, or null when the result
 *  falls outside years 0001–9999, which no reader of a saved plan accepts (an
 *  iteration starting there would be dropped with its assignments and notes). */
export function shiftedDay(iso: string, days: number): string | null {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d + days);
  const year = date.getUTCFullYear();
  if (!(year >= 1 && year <= 9999)) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Day of the week of `iso` (0 = Sunday), by calendar days. */
export function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date.getUTCDay();
}

/** Moves iteration `id` to start on the Monday of `isoDate` and respaces the
 *  others two weeks apart around it. Returns `iterations` itself when the date
 *  is unreadable, the id is unknown, or the iteration already starts that week
 *  (even if the others aren't two weeks apart), or when a respaced start date
 *  would fall outside years 0001–9999, so callers can skip the undo step and
 *  sync. */
export function withIterationStart<T extends { id: string; startDate: string }>(
  iterations: T[],
  id: string,
  isoDate: string,
): T[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return iterations;
  const day = weekdayOf(isoDate);
  const anchor = shiftedDay(isoDate, day === 0 ? -6 : 1 - day);
  if (anchor === null) return iterations;
  const anchorIdx = iterations.findIndex(i => i.id === id);
  if (anchorIdx === -1 || iterations[anchorIdx].startDate === anchor) return iterations;
  const starts = iterations.map((_, idx) => shiftedDay(anchor, (idx - anchorIdx) * 14));
  if (starts.some(s => s === null)) return iterations;
  return iterations.map((iter, idx) => ({ ...iter, startDate: starts[idx] as string }));
}


/** `value` when a date input holds a whole date worth applying, else null.
 *  While a year is typed digit by digit, Chrome reports `0002-…`, `0020-…`,
 *  `0202-…`, so years before 1000 count as unfinished. */
export function completeDateInput(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1000) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return value;
}

/** Milliseconds from `now` until the next local midnight. Builds the target
 *  from calendar fields, so a DST change that day can't make it fire an hour
 *  early or late. */
export function msUntilNextDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** The iteration start-date button's tooltip, e.g. "Set start date (currently
 *  Mon, Jan 5, 2026)", from a stored `YYYY-MM-DD`. Formats the calendar day in
 *  UTC so the viewer's time zone and DST can't shift it; an unreadable value is
 *  shown as stored. */
export function startDateTitle(iso: string): string {
  let label = iso;
  if (isCalendarDay(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(0);
    date.setUTCFullYear(y, m - 1, d);
    label = date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }
  return `Set start date (currently ${label})`;
}
