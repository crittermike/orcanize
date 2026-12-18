import { addCalendarDays, milestoneLabel, projectLabel, scheduledReleases } from './milestones.ts';
import { personLabel } from './personLabel.ts';
import { planLabel } from './planName.ts';
import { safeHref } from './safeHref.ts';
import type { Person, Project } from './types.ts';

/* iCalendar (RFC 5545) export of the plan's project and milestone ship dates:
 * one all-day event per release from scheduledReleases. UIDs are stable per
 * project/milestone so re-importing updates moved dates in most calendar apps.
 * Returns null when nothing has a ship date, so callers can say so instead
 * of downloading an empty calendar. */

/** Escape a TEXT value: backslash, semicolon, comma and newlines. */
export function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold a content line to at most 75 octets per line, without splitting UTF-8 characters. */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const icsDate = (iso: string) => iso.replace(/-/g, '');

const icsTimestamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Characters allowed in a UID's id part; anything else is percent-encoded. */
const uidPart = (s: string) => encodeURIComponent(s);

export function exportReleasesIcs(opts: {
  title: string;
  slug: string;
  planUrl: string;
  projects: Project[];
  /** Plan people, to name each release's project DRI. */
  people?: Person[];
  now?: Date;
}): string | null {
  const releases = scheduledReleases(opts.projects);
  if (releases.length === 0) return null;
  const stamp = icsTimestamp(opts.now ?? new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Orcanize//Release calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`${planLabel(opts.title)} releases`)}`,
  ];
  for (const r of releases) {
    const name = projectLabel(r.project);
    const summary = r.milestone ? `${name} · ${milestoneLabel(r.milestone)} ships` : `${name} ships`;
    const link = safeHref(r.milestone?.url) ?? safeHref(r.project.url);
    const dri = r.project.driId ? opts.people?.find(p => p.id === r.project.driId) : undefined;
    const description = [
      `Plan: ${opts.planUrl}`,
      ...(dri ? [`DRI: ${personLabel(dri)}`] : []),
      ...(link ? [`Link: ${link}`] : []),
    ].join('\n');
    const end = addCalendarDays(r.releaseDate, 1);
    const id = r.milestone ? `${uidPart(r.project.id)}-${uidPart(r.milestone.id)}` : uidPart(r.project.id);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${id}@${uidPart(opts.slug)}.orcanize`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(r.releaseDate)}`,
      // Past year 9999 the next day isn't a valid DATE; a DATE DTSTART alone is a one-day event.
      ...(/^\d{4}-/.test(end) ? [`DTEND;VALUE=DATE:${icsDate(end)}`] : []),
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      ...(link ? [`URL:${link.replace(/[\r\n]/g, '')}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}
