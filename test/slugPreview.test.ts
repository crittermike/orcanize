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

test('previewSlug folds accents like the server', () => {
  assert.equal(previewSlug('Café Roadmap'), 'cafe-roadmap');
  assert.equal(previewSlug('Ünïcödé Q3'), 'unicode-q3');
});

test('previewSlug cuts at 80 characters without a trailing hyphen', () => {
  assert.equal(previewSlug('a'.repeat(79) + ' b'), 'a'.repeat(79));
  assert.equal(previewSlug('x'.repeat(77) + ' ' + 'y'.repeat(30)), 'x'.repeat(77) + '-yy');
});
