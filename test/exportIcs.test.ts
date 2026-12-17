import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeIcsText, exportReleasesIcs, foldIcsLine } from '../src/exportIcs.ts';
import type { Project } from '../src/types.ts';

const project = (id: string, overrides: Partial<Project> = {}): Project => ({
  id,
  name: `Project ${id}`,
  color: '#000000',
  ...overrides,
});

const ics = (projects: Project[]) => exportReleasesIcs({
  title: 'Q3, plan',
  slug: 'q3',
  planUrl: 'https://example.com/q3',
  projects,
  now: new Date('2026-12-07T19:00:00.123Z'),
});

const events = (text: string) => text.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1);

test('escapeIcsText escapes backslashes, semicolons, commas and newlines', () => {
  assert.equal(escapeIcsText('a\\b;c,d\ne\r\nf'), 'a\\\\b\\;c\\,d\\ne\\nf');
});

test('one all-day event per project and milestone ship date, CRLF line endings', () => {
  const out = ics([
    project('a', { name: 'Exports', releaseDate: '2026-12-31', url: 'https://github.com/o/r/issues/1' }),
    project('b', { name: 'Search', milestones: [{ id: 'm1', name: 'M1: Backend', releaseDate: '2027-01-15' }, { id: 'm2', name: 'No date' }] }),
    project('c', { name: 'Gone', releaseDate: '2026-12-20', descoped: true }),
    project('d', { name: 'Undated' }),
  ]);
  assert.ok(out.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(out), 'every newline is CRLF');
  assert.match(out, /X-WR-CALNAME:Q3\\, plan releases\r\n/);
  const [exportsEvent, searchEvent, ...rest] = events(out);
  assert.equal(rest.length, 0);
  assert.match(exportsEvent, /UID:a@q3\.orcanize\r\n/);
  assert.match(exportsEvent, /DTSTAMP:20261207T190000Z\r\n/);
  assert.match(exportsEvent, /DTSTART;VALUE=DATE:20261231\r\n/);
  assert.match(exportsEvent, /DTEND;VALUE=DATE:20270101\r\n/);
  assert.match(exportsEvent, /SUMMARY:Exports ships\r\n/);
  assert.match(exportsEvent, /DESCRIPTION:Plan: https:\/\/example\.com\/q3\\nLink: https:\/\/github\.com\/o\/r\/issues\/1\r\n/);
  assert.match(exportsEvent, /URL:https:\/\/github\.com\/o\/r\/issues\/1\r\n/);
  assert.match(searchEvent, /UID:b-m1@q3\.orcanize\r\n/);
  assert.match(searchEvent, /SUMMARY:Search · M1: Backend ships\r\n/);
  assert.doesNotMatch(searchEvent, /URL:/);
});

test('unsafe saved links are left out; an unsafe milestone link falls back to the project link', () => {
  const [unsafeEvent, plainEvent, fallbackEvent] = events(ics([
    project('a', { releaseDate: '2026-12-31', url: 'javascript:alert(1)' }),
    project('b', { releaseDate: '2026-12-31', url: 'see doc', milestones: [] }),
    project('c', {
      url: 'https://github.com/o/r/issues/3',
      milestones: [{ id: 'm1', name: 'M1', releaseDate: '2027-01-15', url: 'data:text/html,<b>x</b>' }],
    }),
  ]));
  for (const event of [unsafeEvent, plainEvent]) {
    assert.doesNotMatch(event, /URL:/);
    assert.doesNotMatch(event, /Link:/);
  }
  assert.match(fallbackEvent, /URL:https:\/\/github\.com\/o\/r\/issues\/3\r\n/);
  assert.match(fallbackEvent, /\\nLink: https:\/\/github\.com\/o\/r\/issues\/3\r\n/);
  assert.doesNotMatch(fallbackEvent, /data:/);
});

test('a 9999-12-31 ship date has no DTEND, since the next day is past year 9999', () => {
  const out = events(ics([
    project('a', { releaseDate: '9999-12-31' }),
    project('b', { releaseDate: '9999-12-30' }),
  ]));
  const last = out.find((e) => e.includes('UID:a@'))!;
  const earlier = out.find((e) => e.includes('UID:b@'))!;
  assert.match(last, /DTSTART;VALUE=DATE:99991231\r\n/);
  assert.doesNotMatch(last, /DTEND/);
  assert.match(earlier, /DTEND;VALUE=DATE:99991231\r\n/);
});

test('UIDs stay the same when a ship date moves', () => {
  const uid = (date: string) => /UID:(.*)\r\n/.exec(ics([project('a', { releaseDate: date })]))![1];
  assert.equal(uid('2026-12-01'), uid('2027-02-01'));
});

test('long lines fold at 75 octets without splitting characters', () => {
  const line = `SUMMARY:${'é'.repeat(100)}`;
  const folded = foldIcsLine(line);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(new TextEncoder().encode(part).length <= 75);
  assert.equal(parts.map((p, i) => (i ? p.slice(1) : p)).join(''), line);
});

test('returns null when no active project or milestone has a ship date', () => {
  assert.equal(ics([]), null);
  assert.equal(ics([project('a'), project('b', { milestones: [{ id: 'm', name: 'M1' }] })]), null);
  assert.equal(ics([project('a', { descoped: true, releaseDate: '2026-12-10', milestones: [{ id: 'm', name: 'M1', releaseDate: '2026-12-11' }] })]), null);
  assert.equal(events(ics([project('a', { releaseDate: '2026-12-10' })]) ?? '').length, 1);
});

test('a blank plan title names the calendar "Untitled plan releases"', () => {
  const out = exportReleasesIcs({
    title: '  ',
    slug: 'q4-big-orca-plan',
    planUrl: 'https://example.com/q4-big-orca-plan',
    projects: [project('a', { releaseDate: '2026-12-31' })],
  });
  assert.match(out ?? '', /X-WR-CALNAME:Untitled plan releases\r\n/);
});

test('events name their project DRI while that person is still in the plan', () => {
  const out = exportReleasesIcs({
    title: 'Q3',
    slug: 'q3',
    planUrl: 'https://example.com/q3',
    people: [{ id: 'p1', name: 'Ana, Lead' }, { id: 'p2', name: '  ' }],
    projects: [
      project('a', { releaseDate: '2026-12-31', driId: 'p1', milestones: [{ id: 'm1', name: 'M1', releaseDate: '2027-01-15' }] }),
      project('b', { releaseDate: '2026-12-30', driId: 'p2' }),
      project('c', { releaseDate: '2026-12-29' }),
      project('d', { releaseDate: '2026-12-28', driId: 'gone' }),
    ],
    now: new Date('2026-12-07T19:00:00Z'),
  })!;
  const desc = (e: string) => e.match(/DESCRIPTION:(.*)\r\n/)![1];
  const byUid = Object.fromEntries(events(out).map(e => [e.match(/UID:([^@]*)@/)![1], desc(e)]));
  assert.equal(byUid.a, 'Plan: https://example.com/q3\\nDRI: Ana\\, Lead');
  assert.equal(byUid['a-m1'], 'Plan: https://example.com/q3\\nDRI: Ana\\, Lead');
  assert.equal(byUid.b, 'Plan: https://example.com/q3\\nDRI: Unnamed person');
  assert.equal(byUid.c, 'Plan: https://example.com/q3');
  assert.equal(byUid.d, 'Plan: https://example.com/q3');
});
