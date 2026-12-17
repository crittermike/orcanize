import { milestoneLabel, projectLabel, type ScheduledRelease } from './milestones.ts';
import type { TargetStatus } from './scope.ts';

export const FORECAST_LABEL: Record<TargetStatus, string> = { 'on-track': 'On track', 'at-risk': 'At risk', late: 'Late' };

const parseISODate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(y, m - 1, d);
  date.setHours(0, 0, 0, 0);
  return date;
};
const toISODate = (d: Date) =>
  `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Text for a week header release: its name, kind, ship date and scope forecast. */
export function describeRelease({ project, milestone, releaseDate, forecast }: ScheduledRelease, today: Date = new Date()) {
  const projectName = projectLabel(project);
  const name = milestone ? `${projectName} · ${milestoneLabel(milestone)}` : projectName;
  // Visible text puts a milestone's own name first, so truncation cuts the project name instead.
  const text = milestone ? `${milestoneLabel(milestone)} · ${projectName}` : projectName;
  const day = (iso: string) => parseISODate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  // "Mar 30–Apr 13", or "Mar 2–16" when both weeks are in the same month (like `finishCellText`).
  const rangeEnd = (from: string, to: string) =>
    from.slice(0, 7) === to.slice(0, 7) ? String(parseISODate(to).getDate()) : day(to);
  const finish = forecast?.finishWeek
    ? `${day(forecast.finishWeek)}${forecast.finishWeekEnd ? `–${rangeEnd(forecast.finishWeek, forecast.finishWeekEnd)}` : ''}`
    : null;
  const forecastText = forecast
    ? `${FORECAST_LABEL[forecast.status]}${finish
      ? `, forecast to finish the week of ${finish}`
      : forecast.status === 'late' && releaseDate >= toISODate(today) ? ', no finish in sight at the current pace' : ''}`
    : '';
  const kind = milestone ? 'Milestone ships' : 'Release';
  const date = parseISODate(releaseDate).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return {
    name,
    /** Visible text in the week header and its "+N more" popover. */
    text,
    finish: forecast?.finishWeek ? day(forecast.finishWeek) : null,
    date,
    kind,
    forecastText,
    /** Accessible name for header release buttons; starts with their visible text (WCAG 2.5.3). */
    label: `${text}, ${kind} ${date}${forecastText ? `, ${forecastText}` : ''}`,
    /** Hover text for a release in the week header or its "+N more" popover. */
    tooltip: `${name}\n${kind} ${date}${forecastText ? `\n${forecastText}` : ''}`,
  };
}
