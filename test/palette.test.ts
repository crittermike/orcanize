import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, colorName, darkBgFor, darkInkFor, fillVars, inkFor, nextProjectColor } from '../src/palette.ts';

test('inkFor and darkBgFor return the paired colors for a palette color', () => {
  assert.equal(inkFor('#fecaca'), '#7f1d1d');
  assert.equal(darkBgFor('#fed7aa'), '#9a3412');
});

test('palette lookups ignore case', () => {
  assert.equal(inkFor('#FECACA'), '#7f1d1d');
  assert.equal(darkBgFor('#FECACA'), '#7f1d1d');
});

test('unknown colors keep their own background in dark mode', () => {
  assert.equal(darkBgFor('#123456'), '#123456');
});

test('inkFor picks light text on a dark custom color and dark text on a light one', () => {
  assert.equal(inkFor('#123456'), '#f1f5f9');
  assert.equal(inkFor('#1E40AF'), '#f1f5f9');
  assert.equal(inkFor('rgb(15, 118, 110)'), '#f1f5f9');
  assert.equal(inkFor('#fde68a'), '#1e293b');
});

test('inkFor uses black on a mid-tone custom color where neither ink reaches 4.5:1', () => {
  assert.equal(inkFor('#ef4444'), '#000000');
});

test('inkFor composites a translucent custom color on the white surface', () => {
  assert.equal(inkFor('rgba(0,0,0,0.1)'), '#1e293b');
  assert.equal(inkFor('#0000001a'), '#1e293b');
  assert.equal(inkFor('rgba(0, 0, 0, 0.9)'), '#f1f5f9');
});

test('darkInkFor composites a translucent custom color on the dark surface', () => {
  assert.equal(darkInkFor('rgba(255,255,255,0.1)'), '#f1f5f9');
  assert.equal(darkInkFor('rgba(0,0,0,0.1)'), '#f1f5f9');
});

test('fillVars darkens over-capacity stripes under light ink', () => {
  const vars = fillVars('#1e40af');
  assert.equal(vars['--cc-ink'], '#f1f5f9');
  assert.equal(vars['--cc-stripe'], 'rgb(0 0 0 / 0.3)');
  assert.equal(vars['--cc-dark-stripe'], 'rgb(0 0 0 / 0.3)');
});

test('inkFor keeps dark text on a custom color it cannot parse', () => {
  assert.equal(inkFor('navy'), '#1e293b');
});

test('colorName names palette colors for screen readers, ignoring case', () => {
  assert.equal(colorName('#FECACA'), 'rose');
  assert.equal(colorName('#e2e8f0'), 'slate');
  assert.equal(colorName('#123456'), 'custom');
});

test('nextProjectColor starts at the first palette color', () => {
  assert.equal(nextProjectColor([]), COLORS[0]);
});

test('nextProjectColor fills a gap left by a deleted project', () => {
  assert.equal(nextProjectColor([{ color: COLORS[0] }, { color: COLORS[2] }]), COLORS[1]);
});

test('nextProjectColor picks the least-used color once all are taken', () => {
  const all = COLORS.map(color => ({ color }));
  assert.equal(nextProjectColor(all), COLORS[0]);
  assert.equal(nextProjectColor([...all, { color: COLORS[0] }, { color: COLORS[1].toUpperCase() }]), COLORS[2]);
});

test('nextProjectColor ignores custom colors', () => {
  assert.equal(nextProjectColor([{ color: '#123456' }, { color: COLORS[0] }]), COLORS[1]);
});

test('fillVars pairs a palette color with its dark chart color and light ink', () => {
  assert.deepEqual(fillVars('#FECACA'), {
    '--cc': '#FECACA',
    '--cc-ink': '#7f1d1d',
    '--cc-dark': '#7f1d1d',
    '--cc-dark-ink': '#f1f5f9',
    '--cc-stripe': 'rgb(255 255 255 / 0.6)',
    '--cc-dark-stripe': 'rgb(0 0 0 / 0.3)',
  });
});

test('fillVars keeps a custom color and its ink in dark mode', () => {
  assert.deepEqual(fillVars('#ffeeaa'), {
    '--cc': '#ffeeaa',
    '--cc-ink': '#1e293b',
    '--cc-dark': '#ffeeaa',
    '--cc-dark-ink': '#1e293b',
    '--cc-stripe': 'rgb(255 255 255 / 0.6)',
    '--cc-dark-stripe': 'rgb(255 255 255 / 0.6)',
  });
});

test('darkInkFor keeps light text on palette dark colors', () => {
  for (const c of COLORS) assert.equal(darkInkFor(c.toUpperCase()), '#f1f5f9');
});

test('darkInkFor picks dark text on a light custom color and light text on a dark one', () => {
  assert.equal(darkInkFor('#93c5fd'), '#1e293b');
  assert.equal(darkInkFor('#FFF'), '#1e293b');
  assert.equal(darkInkFor('#123456'), '#f1f5f9');
  assert.equal(darkInkFor('#000'), '#f1f5f9');
});

test('darkInkFor reads #rgba, #rrggbbaa and rgb() colors', () => {
  assert.equal(darkInkFor('#ffffffff'), '#1e293b');
  assert.equal(darkInkFor('#000f'), '#f1f5f9');
  assert.equal(darkInkFor('rgb(255, 255, 255)'), '#1e293b');
  assert.equal(darkInkFor('rgba(100% 100% 100% / 0.5)'), '#1e293b');
  assert.equal(darkInkFor('rgb(1, 2, 3)'), '#f1f5f9');
});

test('ink helpers read rgb() and rgba() with spaces before the closing parenthesis', () => {
  assert.equal(inkFor('rgb(15, 118, 110 )'), '#f1f5f9');
  assert.equal(darkInkFor('rgb(15, 118, 110 )'), '#f1f5f9');
  assert.equal(inkFor('rgba( 0, 0, 0, 0.1 )'), '#1e293b');
  assert.equal(darkInkFor('rgba(0 0 0 / 0.1  )'), '#f1f5f9');
});

test('darkInkFor uses black or white on a mid-tone custom color', () => {
  assert.equal(darkInkFor('#808080'), '#000000');
  assert.equal(darkInkFor('#727272'), '#ffffff');
  assert.equal(darkInkFor('#6f6f6f'), '#f1f5f9');
});

test('darkInkFor falls back to inkFor for a custom color it cannot parse', () => {
  assert.equal(darkInkFor('white'), '#1e293b');
  assert.equal(darkInkFor('rgb(nope)'), '#1e293b');
});

test('fillVars gives a dark custom color light ink in dark mode', () => {
  assert.equal(fillVars('#123456')['--cc-dark-ink'], '#f1f5f9');
});
