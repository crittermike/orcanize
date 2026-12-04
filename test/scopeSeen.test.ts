import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hadScope, rememberScope } from '../src/scopeSeen.ts';

const KEY = 'scope-seen-v1';

function setup(initialValue: string | null = null, { throwOnSet = false } = {}) {
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (throwOnSet) throw new Error('quota exceeded');
      values.set(key, value);
    },
  };
  if (initialValue !== null) values.set(KEY, initialValue);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

  return {
    stored: () => JSON.parse(values.get(KEY) ?? 'null'),
    restore: () => {
      if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    },
  };
}

const url = (n: number) => `https://github.com/acme/app/issues/${n}`;

test('rememberScope toggles hadScope', (t) => {
  const env = setup();
  t.after(env.restore);
  assert.equal(hadScope(url(1)), false);
  rememberScope(url(1), true);
  assert.equal(hadScope(url(1)), true);
  rememberScope(url(1), false);
  assert.equal(hadScope(url(1)), false);
  assert.deepEqual(env.stored(), []);
});

test('newest URL is first and re-remembering does not reorder or duplicate', (t) => {
  const env = setup();
  t.after(env.restore);
  rememberScope(url(1), true);
  rememberScope(url(2), true);
  rememberScope(url(1), true);
  assert.deepEqual(env.stored(), [url(2), url(1)]);
});

test('keeps at most 200 URLs, dropping the oldest', (t) => {
  const env = setup();
  t.after(env.restore);
  for (let n = 1; n <= 201; n++) rememberScope(url(n), true);
  const stored = env.stored();
  assert.equal(stored.length, 200);
  assert.equal(stored[0], url(201));
  assert.equal(hadScope(url(1)), false);
  assert.equal(hadScope(url(2)), true);
});

test('malformed stored values read as not seen', (t) => {
  for (const raw of ['{not json', '{"a":1}', '"x"', `[1, null, {"u":"${url(1)}"}]`]) {
    const env = setup(raw);
    try {
      assert.equal(hadScope(url(1)), false, raw);
      rememberScope(url(1), true);
      assert.equal(hadScope(url(1)), true, raw);
    } finally {
      env.restore();
    }
  }
  const env = setup(JSON.stringify([5, url(2)]));
  t.after(env.restore);
  assert.equal(hadScope(url(2)), true);
});

test('a throwing setItem does not throw', (t) => {
  const env = setup(null, { throwOnSet: true });
  t.after(env.restore);
  assert.doesNotThrow(() => rememberScope(url(1), true));
  assert.equal(hadScope(url(1)), false);
});
