import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetVisit, getVisited, recordVisit, renameVisit, restoreVisit, visitedAtOf } from '../src/visited.ts';

function setup(initialValue: string | null = null) {
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const previousNow = Date.now;
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  if (initialValue !== null) values.set('allocation-planner.visited.v1', initialValue);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

  return {
    setNow: (now: number) => { Date.now = () => now; },
    restore: () => {
      Date.now = previousNow;
      if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    },
  };
}

test('getVisited returns records newest first', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('first');
  env.setNow(200);
  recordVisit('second');

  assert.deepEqual(getVisited(), [
    { slug: 'second', visitedAt: 200 },
    { slug: 'first', visitedAt: 100 },
  ]);
});

test('recordVisit updates an existing slug timestamp', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('plan');
  env.setNow(200);
  recordVisit('other');
  env.setNow(300);
  recordVisit('plan');

  assert.deepEqual(getVisited(), [
    { slug: 'plan', visitedAt: 300 },
    { slug: 'other', visitedAt: 200 },
  ]);
});

test('forgetVisit removes only the requested slug', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('keep');
  recordVisit('remove');

  forgetVisit('remove');

  assert.deepEqual(getVisited(), [{ slug: 'keep', visitedAt: 100 }]);
});

test('renameVisit moves the current browser’s visit to the new slug', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('old-plan');
  env.setNow(200);
  recordVisit('other');

  renameVisit('old-plan', 'new-plan');

  assert.deepEqual(getVisited(), [
    { slug: 'other', visitedAt: 200 },
    { slug: 'new-plan', visitedAt: 100 },
  ]);
});

test('malformed stored JSON is ignored and can be replaced by a new visit', (t) => {
  const env = setup('{invalid');
  t.after(env.restore);

  assert.deepEqual(getVisited(), []);

  env.setNow(100);
  recordVisit('recovered');

  assert.deepEqual(getVisited(), [{ slug: 'recovered', visitedAt: 100 }]);
});

test('a stored array is ignored and can be replaced by a new visit', (t) => {
  const env = setup(JSON.stringify(['q1-plan', 'q2-plan']));
  t.after(env.restore);

  assert.deepEqual(getVisited(), []);

  env.setNow(100);
  recordVisit('recovered');

  assert.deepEqual(getVisited(), [{ slug: 'recovered', visitedAt: 100 }]);
});

test('stored visits without a finite number timestamp are dropped', (t) => {
  const env = setup('{"a":5,"b":"soon","c":null,"d":9}');
  t.after(env.restore);

  assert.deepEqual(getVisited().map((v) => v.slug), ['d', 'a']);

  env.setNow(100);
  recordVisit('new');

  assert.deepEqual(getVisited(), [
    { slug: 'new', visitedAt: 100 },
    { slug: 'd', visitedAt: 9 },
    { slug: 'a', visitedAt: 5 },
  ]);
});

test('renameVisit to an Object.prototype name keeps the plan', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('q4-plan');
  renameVisit('q4-plan', 'constructor');
  renameVisit('toString', 'other');

  assert.deepEqual(getVisited(), [{ slug: 'constructor', visitedAt: 100 }]);
  forgetVisit('valueOf');
  assert.deepEqual(getVisited(), [{ slug: 'constructor', visitedAt: 100 }]);
  forgetVisit('constructor');
  assert.deepEqual(getVisited(), []);
});

test('restoreVisit puts a forgotten visit back in its original place', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('oldest');
  env.setNow(200);
  recordVisit('middle');
  env.setNow(300);
  recordVisit('newest');
  const [removed] = getVisited().filter(v => v.slug === 'middle');

  forgetVisit('middle');
  restoreVisit(removed);

  assert.deepEqual(getVisited().map(v => v.slug), ['newest', 'middle', 'oldest']);
  assert.equal(getVisited()[1].visitedAt, 200);
});

test('restoreVisit keeps a newer visit made after the removal', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('plan');
  forgetVisit('plan');
  env.setNow(500);
  recordVisit('plan');

  restoreVisit({ slug: 'plan', visitedAt: 100 });

  assert.deepEqual(getVisited(), [{ slug: 'plan', visitedAt: 500 }]);
});

test('visitedAtOf returns the stored time, or null for a slug not in the recent plans', (t) => {
  const env = setup(JSON.stringify({ plan: 100, text: 'soon', infinite: null }));
  t.after(env.restore);

  assert.equal(visitedAtOf('plan'), 100);
  assert.equal(visitedAtOf('missing'), null);
  assert.equal(visitedAtOf('text'), null);
  assert.equal(visitedAtOf('infinite'), null);
});

test('visitedAtOf reads an Object.prototype name only when that plan was visited', (t) => {
  const env = setup();
  t.after(env.restore);

  assert.equal(visitedAtOf('constructor'), null);
  assert.equal(visitedAtOf('toString'), null);
  assert.equal(visitedAtOf('valueOf'), null);
  assert.equal(visitedAtOf('__proto__'), null);

  env.setNow(100);
  recordVisit('constructor');
  assert.equal(visitedAtOf('constructor'), 100);
  assert.equal(visitedAtOf('toString'), null);
});

test('visitedAtOf follows forgetVisit and renameVisit', (t) => {
  const env = setup();
  t.after(env.restore);
  env.setNow(100);
  recordVisit('gone');
  env.setNow(200);
  recordVisit('old');

  forgetVisit('gone');
  assert.equal(visitedAtOf('gone'), null);

  renameVisit('old', 'new');
  assert.equal(visitedAtOf('old'), null);
  assert.equal(visitedAtOf('new'), 200);
});
