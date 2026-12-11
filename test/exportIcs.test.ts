import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeIcsText, exportReleasesIcs, foldIcsLine } from '../src/exportIcs.ts';
import { applyFlagParams, isFlagOn } from '../src/featureFlags.ts';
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
  assert.match(searchEvent, /SUMMARY:Search — M1: Backend ships\r\n/);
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

test('feature flag is off by default and toggled by ?ff=', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  assert.equal(isFlagOn('release-ics', storage), false);
  applyFlagParams('?ff=release-ics', storage);
  assert.equal(isFlagOn('release-ics', storage), true);
  applyFlagParams('?ff=-release-ics', storage);
  assert.equal(isFlagOn('release-ics', storage), false);
});

test('feature flag stays off when localStorage access throws', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    assert.equal(isFlagOn('release-ics'), false);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
