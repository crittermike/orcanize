import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CREATE_PLAN_FALLBACK, NEXT_QUARTER_FALLBACK, createPlanErrorMessage } from '../src/createPlanError.ts';

test('empty or non-JSON bodies get the generic message with the status', () => {
  assert.equal(createPlanErrorMessage(503, ''), `${CREATE_PLAN_FALLBACK} (HTTP 503)`);
  assert.equal(createPlanErrorMessage(502, '<html><body>Bad Gateway</body></html>'), `${CREATE_PLAN_FALLBACK} (HTTP 502)`);
  assert.equal(createPlanErrorMessage(500, 'null'), `${CREATE_PLAN_FALLBACK} (HTTP 500)`);
});

test('JSON bodies use message, then a prose error', () => {
  assert.equal(createPlanErrorMessage(400, '{"error":"name required"}'), 'Name required');
  assert.equal(createPlanErrorMessage(429, '{"error":"too_many_attempts","message":"Wait a minute."}'), 'Wait a minute.');
});

test('error codes and blank strings fall back to the generic message', () => {
  assert.equal(createPlanErrorMessage(413, '{"error":"too_large"}'), `${CREATE_PLAN_FALLBACK} (HTTP 413)`);
  assert.equal(createPlanErrorMessage(400, '{"error":"  ","message":""}'), `${CREATE_PLAN_FALLBACK} (HTTP 400)`);
});

test('markup and serialized JSON in message or error fall back', () => {
  const generic = `${CREATE_PLAN_FALLBACK} (HTTP 502)`;
  assert.equal(createPlanErrorMessage(502, JSON.stringify({ message: '<h1>Bad Gateway</h1>' })), generic);
  assert.equal(createPlanErrorMessage(502, JSON.stringify({ error: '<html><body>Bad</body></html>' })), generic);
  assert.equal(createPlanErrorMessage(502, JSON.stringify({ message: '{"error":"x"}' })), generic);
  assert.equal(createPlanErrorMessage(502, JSON.stringify({ error: '["a"]' })), generic);
  assert.equal(createPlanErrorMessage(400, JSON.stringify({ message: '<b>x</b>', error: 'name required' })), 'Name required');
  assert.equal(createPlanErrorMessage(400, JSON.stringify({ error: 'name must be < 80 chars' })), 'Name must be < 80 chars');
});

test('a caller-supplied fallback replaces the generic line but not server prose', () => {
  assert.equal(createPlanErrorMessage(413, '{"error":"too_large"}', NEXT_QUARTER_FALLBACK), `${NEXT_QUARTER_FALLBACK} (HTTP 413)`);
  assert.equal(createPlanErrorMessage(0, '', NEXT_QUARTER_FALLBACK), NEXT_QUARTER_FALLBACK);
  assert.equal(createPlanErrorMessage(400, '{"error":"invalid state"}', NEXT_QUARTER_FALLBACK), 'Invalid state');
});
