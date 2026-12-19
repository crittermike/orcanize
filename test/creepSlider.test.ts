import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creepValueText, fmtMult, fmtRate } from '../src/creepSlider.ts';

test('creepValueText names the break-even when it is on the slider', () => {
  assert.equal(creepValueText(0.85, 0.85), '0.85× the current creep rate (target: up to 0.85×)');
  assert.equal(creepValueText(0, 1.2), 'No new scope (target: up to 1.2×)');
});

test('creepValueText leaves out the target when there is none', () => {
  assert.equal(creepValueText(1, null), '1× the current creep rate');
  assert.equal(creepValueText(0, null), 'No new scope');
});

test('fmtMult never reads 0× for a positive multiplier', () => {
  assert.equal(creepValueText(0.5, 0.004), '0.5× the current creep rate (target: up to <0.01×)');
  assert.equal(fmtMult(0.004), '<0.01×');
  assert.equal(fmtMult(0.005), '0.01×');
  assert.equal(fmtMult(0), '0×');
});

test('fmtRate never reads 0 for a positive rate', () => {
  assert.equal(fmtRate(0.0375), '<0.1');
  assert.equal(fmtRate(0), '0');
  assert.equal(fmtRate(0.05), '0.1');
  assert.equal(fmtRate(0.75), '0.8');
});
