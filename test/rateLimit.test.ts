import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../server/rateLimit.js';

test('unlock limiter drops expired keys and still blocks an active key', () => {
  let t = 0;
  const limiter = createRateLimiter({ windowMs: 60_000, max: 8, now: () => t });
  for (let i = 0; i < 50; i++) limiter.check(`stale:${i}`);
  assert.equal(limiter.size, 50);

  t = 60_001;
  for (let i = 0; i < 8; i++) assert.equal(limiter.check('active'), true);
  assert.equal(limiter.check('active'), false);
  assert.equal(limiter.size, 1);
});

test('unlock limiter resets a key after its window and on clear', () => {
  let t = 0;
  const limiter = createRateLimiter({ windowMs: 1000, max: 2, now: () => t });
  assert.equal(limiter.check('k'), true);
  assert.equal(limiter.check('k'), true);
  assert.equal(limiter.check('k'), false);
  t = 1001;
  assert.equal(limiter.check('k'), true);
  limiter.clear('k');
  assert.equal(limiter.size, 0);
});
