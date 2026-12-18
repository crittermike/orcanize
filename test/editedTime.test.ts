import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editedLabel, editedTitle, timeAgo } from '../src/editedTime.ts';

const now = Date.UTC(2026, 11, 15, 12);

test('editedLabel says the time is the last edit', () => {
  assert.equal(editedLabel(now - 10_000, now), 'Edited just now');
  assert.equal(editedLabel(now - 12 * 60_000, now), 'Edited 12m ago');
  assert.equal(editedLabel(now - 3 * 3600_000, now), 'Edited 3h ago');
  assert.equal(editedLabel(now - 2 * 86_400_000, now), 'Edited 2d ago');
});

test('editedLabel writes an older date out like ship dates, with the year only outside this year', () => {
  const localNow = new Date(2026, 11, 15, 12).getTime();
  assert.equal(editedLabel(new Date(2026, 10, 15, 12).getTime(), localNow), 'Edited Nov 15');
  assert.equal(editedLabel(new Date(2025, 11, 3, 12).getTime(), localNow), 'Edited Dec 3, 2025');
  const newYear = new Date(2027, 0, 9, 12).getTime();
  assert.equal(editedLabel(new Date(2026, 11, 31, 23).getTime(), newYear), 'Edited Dec 31, 2026');
});

test('editedTitle gives the exact local date and time', () => {
  assert.equal(editedTitle(now), `Last edited ${new Date(now).toLocaleString()}`);
});

test('timeAgo uses the same short units as editedLabel', () => {
  assert.equal(timeAgo(now - 59_000, now), 'just now');
  assert.equal(timeAgo(now - 2 * 60_000, now), '2m ago');
  assert.equal(timeAgo(now - 59 * 60_000, now), '59m ago');
  assert.equal(timeAgo(now - 3 * 3600_000, now), '3h ago');
  assert.equal(timeAgo(now - 30 * 86_400_000, now), '30d ago');
});

test('a timestamp ahead of this clock reads as just now', () => {
  assert.equal(editedLabel(now + 5 * 60_000, now), 'Edited just now');
  assert.equal(timeAgo(now + 5 * 60_000, now), 'just now');
});

test('each unit starts exactly at its boundary', () => {
  assert.equal(editedLabel(now - 60_000 + 1, now), 'Edited just now');
  assert.equal(editedLabel(now - 60_000, now), 'Edited 1m ago');
  assert.equal(editedLabel(now - 3600_000, now), 'Edited 1h ago');
  assert.equal(editedLabel(now - 86_400_000, now), 'Edited 1d ago');
  assert.equal(timeAgo(now - 60_000 + 1, now), 'just now');
  assert.equal(timeAgo(now - 60_000, now), '1m ago');
  assert.equal(timeAgo(now - 3600_000, now), '1h ago');
  assert.equal(timeAgo(now - 86_400_000, now), '1d ago');
});

test('editedLabel shows the date from 7 days, while timeAgo keeps counting days', () => {
  const week = now - 7 * 86_400_000;
  assert.equal(editedLabel(week + 1, now), 'Edited 6d ago');
  assert.match(editedLabel(week, now), /^Edited Dec \d+$/);
  assert.equal(timeAgo(week, now), '7d ago');
  assert.equal(timeAgo(now - 400 * 86_400_000, now), '400d ago');
});
