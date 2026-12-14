/** The id of the week that contains `todayISO` (`YYYY-MM-DD`), or null. A week
 *  covers seven calendar days from its start date. Uses calendar-day
 *  arithmetic so DST can't shift the boundary. */
export function currentWeekId(weeks: { id: string; startDate: string }[], todayISO: string): string | null {
  for (const w of weeks) {
    if (todayISO >= w.startDate && todayISO < addDaysISO(w.startDate, 7)) return w.id;
  }
  return null;
}

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Moves iteration `id` to start on the Monday of `isoDate` and respaces the
 *  others two weeks apart around it. Returns `iterations` itself when the date
 *  is unreadable, the id is unknown, or no start date would change, so callers
 *  can skip the undo step and sync. */
export function withIterationStart<T extends { id: string; startDate: string }>(
  iterations: T[],
  id: string,
  isoDate: string,
): T[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return iterations;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (isNaN(date.getTime())) return iterations;
  const day = date.getUTCDay();
  const anchor = addDaysISO(date.toISOString().slice(0, 10), day === 0 ? -6 : 1 - day);
  const anchorIdx = iterations.findIndex(i => i.id === id);
  if (anchorIdx === -1) return iterations;
  const starts = iterations.map((_, idx) => addDaysISO(anchor, (idx - anchorIdx) * 14));
  if (iterations.every((iter, idx) => iter.startDate === starts[idx])) return iterations;
  return iterations.map((iter, idx) => ({ ...iter, startDate: starts[idx] }));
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
