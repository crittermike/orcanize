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
