import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceSearchParam, searchParam } from '../src/router.ts';

function withWindow(url: string, run: () => void) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let currentUrl = new URL(url);
  const replacements: Array<{ state: unknown; title: string; url: string }> = [];
  let pushes = 0;

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      get location() {
        return {
          get href() { return currentUrl.href; },
          get pathname() { return currentUrl.pathname; },
          get search() { return currentUrl.search; },
        };
      },
      history: {
        replaceState(state: unknown, title: string, url: string) {
          replacements.push({ state, title, url });
          currentUrl = new URL(url, currentUrl);
        },
        pushState() {
          pushes++;
        },
      },
    },
  });

  try {
    run();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
    else delete (globalThis as { window?: unknown }).window;
  }

  return { replacements, pushes, get url() { return currentUrl; } };
}

test('searchParam reads the current query string', () => {
  withWindow('https://example.test/plan/project?milestone=42&view=table#scope', () => {
    assert.equal(searchParam('milestone'), '42');
    assert.equal(searchParam('missing'), null);
  });
});

test('replaceSearchParam sets and deletes one parameter without changing other URL parts or history', () => {
  const browser = withWindow('https://example.test/plan/project?milestone=42&view=table#scope', () => {
    replaceSearchParam('milestone', '84');
    assert.equal(searchParam('milestone'), '84');
    replaceSearchParam('milestone', null);
    assert.equal(searchParam('milestone'), null);
  });

  assert.equal(browser.url.pathname, '/plan/project');
  assert.equal(browser.url.search, '?view=table');
  assert.equal(browser.url.hash, '#scope');
  assert.equal(browser.replacements.length, 2);
  assert.deepEqual(browser.replacements.map(({ state }) => state), [null, null]);
  assert.equal(browser.pushes, 0);
  assert.deepEqual(
    browser.replacements.map(({ url }) => {
      const updatedUrl = new URL(url, 'https://example.test');
      return [updatedUrl.pathname, updatedUrl.search, updatedUrl.hash];
    }),
    [
      ['/plan/project', '?milestone=84&view=table', '#scope'],
      ['/plan/project', '?view=table', '#scope'],
    ],
  );
});
