import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewSlug, reservedSlugMessage } from '../src/slugPreview.ts';

test('previewSlug shows the -2 slug the server gives reserved names', () => {
  assert.equal(previewSlug('API'), 'api-2');
  assert.equal(previewSlug('Ws'), 'ws-2');
  assert.equal(previewSlug(' api '), 'api-2');
  assert.equal(previewSlug('/ws/'), 'ws-2');
});

test('previewSlug leaves other names alone', () => {
  assert.equal(previewSlug('apis'), 'apis');
  assert.equal(previewSlug('API plan'), 'api-plan');
  assert.equal(previewSlug('Q1 Plan'), 'q1-plan');
  assert.equal(previewSlug('!!!'), 'plan');
});

test('reservedSlugMessage names reserved slugs and passes others', () => {
  assert.equal(reservedSlugMessage('api'), '“api” is reserved. Pick another URL.');
  assert.equal(reservedSlugMessage('ws'), '“ws” is reserved. Pick another URL.');
  assert.equal(reservedSlugMessage('api-2'), null);
  assert.equal(reservedSlugMessage('my-plan'), null);
});
