import { localMidnight } from './scope.ts';

/** A ship date (`YYYY-MM-DD`) as "Jan 12", with its year ("Jan 12, 2027") when it isn't `now`'s year. */
export const fmtReleaseDate = (iso: string, now: Date = new Date()): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = localMidnight(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return iso;
  const sameYear = y === now.getFullYear();
  return date.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
};
