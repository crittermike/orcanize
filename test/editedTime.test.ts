import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editedLabel, editedTitle, timeAgo } from '../src/editedTime.ts';

const now = Date.UTC(2026, 11, 15, 12);

test('editedLabel says the time is the last edit', () => {
  assert.equal(editedLabel(now - 10_000, now), 'Edited just now');
  assert.equal(editedLabel(now - 12 * 60_000, now), 'Edited 12m ago');
  assert.equal(editedLabel(now - 3 * 3600_000, now), 'Edited 3h ago');
  assert.equal(editedLabel(now - 2 * 86_400_000, now), 'Edited 2d ago');
  const old = now - 30 * 86_400_000;
  assert.equal(editedLabel(old, now), `Edited ${new Date(old).toLocaleDateString()}`);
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
