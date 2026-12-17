import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_ISSUE_NOTE, issueLinkTitle } from '../src/issueLinkTitle.ts';

test('tooltip carries the full issue title before the GitHub hint', () => {
  assert.equal(
    issueLinkTitle({ number: 123, title: 'A very long issue title that the row truncates' }, false),
    '#123 A very long issue title that the row truncates\nOpen on GitHub',
  );
});

test('demo issues keep the demo note', () => {
  assert.equal(issueLinkTitle({ number: 701, title: 'Exports' }, true), `#701 Exports\n${DEMO_ISSUE_NOTE}`);
});

test('a blank title shows just the number', () => {
  assert.equal(issueLinkTitle({ number: 9, title: '  ' }, false), '#9\nOpen on GitHub');
});
