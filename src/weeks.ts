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
