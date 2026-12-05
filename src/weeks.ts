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


/** A person's open weeks: current and future chart weeks (in chart order)
 *  where they have no assignment at all. Any project, PTO, first-responder
 *  or unavailable assignment counts as planned. Past weeks never count. */
export function openWeeks(
  state: { iterations: { id: string; startDate: string }[]; assignments: { personId: string; weekId: string }[] },
  personId: string,
  todayISO: string,
): { id: string; startDate: string }[] {
  const planned = new Set<string>();
  for (const a of state.assignments) if (a.personId === personId) planned.add(a.weekId);
  const open: { id: string; startDate: string }[] = [];
  for (const iter of state.iterations) {
    for (const i of [0, 1]) {
      const startDate = addDaysISO(iter.startDate, i * 7);
      const id = `${iter.id}:${i}`;
      if (addDaysISO(startDate, 7) <= todayISO || planned.has(id)) continue;
      open.push({ id, startDate });
    }
  }
  return open;
}
