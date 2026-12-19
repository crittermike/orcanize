import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPlainLeftClick, isPlanPath, navigate, replaceSearchParam, replaceSlug, searchParam } from '../src/router.ts';

function withWindow(url: string, run: () => void) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let currentUrl = new URL(url);
  const replacements: Array<{ state: unknown; title: string; url: string }> = [];
  const pushedUrls: string[] = [];
  const events: string[] = [];

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      get location() {
        return {
          get href() { return currentUrl.href; },
          get pathname() { return currentUrl.pathname; },
          get search() { return currentUrl.search; },
          get hash() { return currentUrl.hash; },
        };
      },
      history: {
        replaceState(state: unknown, title: string, url: string) {
          replacements.push({ state, title, url });
          currentUrl = new URL(url, currentUrl);
        },
        pushState(_state: unknown, _title: string, url: string) {
          pushedUrls.push(url);
          currentUrl = new URL(url, currentUrl);
        },
      },
      dispatchEvent(event: Event) {
        events.push(event.type);
        return true;
      },
    },
  });

  try {
    run();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
    else delete (globalThis as { window?: unknown }).window;
  }

  return { replacements, pushedUrls, events, get pushes() { return pushedUrls.length; }, get url() { return currentUrl; } };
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

test('navigate pushes one history entry and dispatches app-navigate when the path changes', () => {
  const browser = withWindow('https://example.test/plan', () => {
    navigate('/plan/p/abc');
  });

  assert.deepEqual(browser.pushedUrls, ['/plan/p/abc']);
  assert.deepEqual(browser.events, ['app-navigate']);
  assert.equal(browser.url.pathname, '/plan/p/abc');
});

test('navigate with replace replaces the current history entry instead of pushing one', () => {
  const browser = withWindow('https://example.test/plan', () => {
    navigate('/', { replace: true });
  });

  assert.deepEqual(browser.pushedUrls, []);
  assert.deepEqual(browser.replacements.map(({ url }) => url), ['/']);
  assert.deepEqual(browser.events, ['app-navigate']);
  assert.equal(browser.url.pathname, '/');
});

test('navigate to the current path neither pushes history nor dispatches an event', () => {
  const browser = withWindow('https://example.test/plan?milestone=42', () => {
    navigate('/plan');
  });

  assert.deepEqual(browser.pushedUrls, []);
  assert.deepEqual(browser.events, []);
});

test('replaceSlug swaps the slug in place and keeps the rest of the URL', () => {
  const browser = withWindow('https://example.test/old-plan/p/abc?milestone=42#scope', () => {
    replaceSlug('new-plan');
  });

  assert.deepEqual(browser.replacements.map(({ url }) => url), ['/new-plan/p/abc?milestone=42#scope']);
  assert.equal(browser.pushes, 0);
  assert.deepEqual(browser.events, ['app-navigate']);
});

test('isPlainLeftClick accepts only unmodified primary-button clicks that are not already handled', () => {
  const plain = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
  assert.equal(isPlainLeftClick(plain), true);
  for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey', 'defaultPrevented'] as const) {
    assert.equal(isPlainLeftClick({ ...plain, [key]: true }), false, key);
  }
  assert.equal(isPlainLeftClick({ ...plain, button: 1 }), false, 'middle button');
  assert.equal(isPlainLeftClick({ ...plain, button: 2 }), false, 'secondary button');
});

test('isPlanPath matches a plan and its project links, in any case, but not Home or other plans', () => {
  assert.equal(isPlanPath('/q4', 'q4'), true);
  assert.equal(isPlanPath('/Q4/p/abc', 'q4'), true);
  assert.equal(isPlanPath('/', 'q4'), false);
  assert.equal(isPlanPath('/q4-2', 'q4'), false);
});
