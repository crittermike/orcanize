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

test('previewSlug keeps styled capital letters like the server', () => {
  assert.equal(previewSlug('𝐐𝟒 𝐑𝐨𝐚𝐝𝐦𝐚𝐩'), 'q4-roadmap');
  assert.equal(previewSlug('ℌello team'), 'hello-team');
});

test('previewSlug spells out letters NFKD leaves alone', () => {
  assert.equal(previewSlug('Øresund launch'), 'oresund-launch');
  assert.equal(previewSlug('Straße plan'), 'strasse-plan');
  assert.equal(previewSlug('Łódź team'), 'lodz-team');
  assert.equal(previewSlug('Æther'), 'aether');
  assert.equal(previewSlug('Đà Nẵng'), 'da-nang');
  assert.equal(previewSlug('Þing'), 'thing');
  assert.equal(previewSlug('Œuvre Ðone'), 'oeuvre-done');
  assert.equal(previewSlug('Kırmızı Takım'), 'kirmizi-takim');
  assert.equal(previewSlug('Ħamrun'), 'hamrun');
  assert.equal(previewSlug('Ŧest'), 'test');
  assert.equal(previewSlug('İstanbul'), 'istanbul');
});

test('previewSlug cuts at 80 characters without a trailing hyphen', () => {
  assert.equal(previewSlug('a'.repeat(79) + ' b'), 'a'.repeat(79));
  assert.equal(previewSlug('x'.repeat(77) + ' ' + 'y'.repeat(30)), 'x'.repeat(77) + '-yy');
});

test('previewSlug gives the next free -N slug when plans already use the name', () => {
  assert.equal(previewSlug('Demo', new Set(['demo'])), 'demo-2');
  assert.equal(previewSlug('Demo', new Set(['demo', 'demo-2'])), 'demo-3');
  assert.equal(previewSlug('Demo', new Set(['demo-2'])), 'demo');
  assert.equal(previewSlug('API', new Set(['api-2'])), 'api-3');
});

test('previewSlug cuts a long taken slug before its suffix', () => {
  const long = 'a'.repeat(80);
  assert.equal(previewSlug(long, new Set([long])), 'a'.repeat(78) + '-2');
  const hyphen = 'x'.repeat(77) + '-yy';
  assert.equal(previewSlug('x'.repeat(77) + ' yy', new Set([hyphen])), 'x'.repeat(77) + '-2');
});
