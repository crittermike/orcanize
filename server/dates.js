// Calendar-day arithmetic on local dates, so DST changes can't shift a day.
export const addDays = (d, n) => {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + n);
  return out;
};

export const mondayOf = (d) => {
  const day = d.getDay();
  return addDays(d, day === 0 ? -6 : 1 - day);
};

export const toISODate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const initialIterationDates = (now = new Date()) => {
  const start = mondayOf(now);
  return [0, 1, 2].map((i) => toISODate(addDays(start, i * 14)));
};

// The day a new plan starts from: the creator's local `YYYY-MM-DD` when it's a
// real day within two days of the server's (time zones span 26 hours), else `now`.
export const startDay = (today, now = new Date()) => {
  if (typeof today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return now;
  const [y, m, d] = today.split('-').map(Number);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  day.setFullYear(y, m - 1, d);
  if (toISODate(day) !== today) return now;
  const serverDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((day - serverDay) / 86_400_000);
  return Math.abs(diff) <= 2 ? day : now;
};
