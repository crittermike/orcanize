import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchSentinelPick } from '../src/sentinelPick.ts';
import { FR_ID, PTO_ID, UNAVAILABLE_ID } from '../src/capacityShared.ts';

test('matchSentinelPick finds a footer option by its label, case-insensitively', () => {
  assert.equal(matchSentinelPick('pto')?.id, PTO_ID);
  assert.equal(matchSentinelPick('  FR ')?.id, FR_ID);
  assert.equal(matchSentinelPick('n/a')?.id, UNAVAILABLE_ID);
});

test('matchSentinelPick finds a footer option by the start of a keyword', () => {
  assert.equal(matchSentinelPick('On-Call')?.id, FR_ID);
  assert.equal(matchSentinelPick('first responder')?.id, FR_ID);
  assert.equal(matchSentinelPick('unavail')?.id, UNAVAILABLE_ID);
  assert.equal(matchSentinelPick('available')?.id, UNAVAILABLE_ID);
  assert.equal(matchSentinelPick('vacation')?.id, PTO_ID);
});

test('matchSentinelPick returns null for blank, one-letter or unrelated text', () => {
  assert.equal(matchSentinelPick(''), null);
  assert.equal(matchSentinelPick('   '), null);
  assert.equal(matchSentinelPick('p'), null);
  assert.equal(matchSentinelPick('billing'), null);
  assert.equal(matchSentinelPick('pto launch'), null);
});
