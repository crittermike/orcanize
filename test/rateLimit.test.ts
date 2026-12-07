import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../server/rateLimit.js';

test('unlock limiter drops expired keys and keeps an active key blocked', () => {
  let t = 0;
  const limiter = createRateLimiter({ windowMs: 60_000, max: 8, now: () => t });
  for (let i = 0; i < 50; i++) limiter.check(`stale:${i}`);

  t = 30_000;
  for (let i = 0; i < 8; i++) assert.equal(limiter.check('active'), true);
  assert.equal(limiter.check('active'), false);
  assert.equal(limiter.size, 51);

  t = 60_001;
  assert.equal(limiter.check('active'), false);
  assert.equal(limiter.size, 1);
});

test('unlock limiter resets a key after its own window between sweeps, and on clear', () => {
  let t = 0;
  const limiter = createRateLimiter({ windowMs: 1000, max: 2, now: () => t });
  limiter.check('other');

  t = 500;
  assert.equal(limiter.check('k'), true);
  assert.equal(limiter.check('k'), true);
  assert.equal(limiter.check('k'), false);

  // Sweep runs here; k's window (ends at 1500) is still open.
  t = 1001;
  assert.equal(limiter.check('k'), false);

  // Next sweep isn't due until 2001, so k must expire on its own.
  t = 1501;
  assert.equal(limiter.check('k'), true);
  limiter.clear('k');
  assert.equal(limiter.check('k'), true);
});

test('unlock limiter clears every key for a renamed slug', () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
  limiter.check('unlock:old:ip1');
  limiter.check('unlock:old:ip2');
  limiter.check('unlock:other:ip1');

  limiter.clearPrefix('unlock:old:');

  assert.equal(limiter.size, 1);
  assert.equal(limiter.check('unlock:old:ip1'), true);
  assert.equal(limiter.check('unlock:other:ip1'), false);
});
