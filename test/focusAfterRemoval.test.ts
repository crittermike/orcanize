import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusAfterRemoval } from '../src/focusAfterRemoval.ts';

type FakeButton = { name: string; focused: number; focus(): void };

function button(name: string): FakeButton {
  return {
    name,
    focused: 0,
    focus() {
      this.focused++;
    },
  };
}

function container(buttons: FakeButton[]) {
  const queried: string[] = [];
  const node = {
    querySelectorAll(selector: string) {
      queried.push(selector);
      return buttons;
    },
  } as unknown as ParentNode;
  return { node, queried };
}

const asElement = (b: FakeButton | null) => b as unknown as HTMLElement | null;

function focusedNames(...all: FakeButton[]) {
  return all.filter((b) => b.focused > 0).map((b) => b.name);
}

test('removing a middle row focuses the next row, now at the removed index', () => {
  const [a, c, d] = [button('a'), button('c'), button('d')];
  const add = button('add');
  focusAfterRemoval(container([a, c, d]).node, '.remove', 1, asElement(add));
  assert.deepEqual(focusedNames(a, c, d, add), ['c']);
});

test('removing the first row focuses the new first row', () => {
  const [b, c] = [button('b'), button('c')];
  const add = button('add');
  focusAfterRemoval(container([b, c]).node, '.remove', 0, asElement(add));
  assert.deepEqual(focusedNames(b, c, add), ['b']);
});

test('removing the last row focuses the previous row', () => {
  const [a, b] = [button('a'), button('b')];
  const add = button('add');
  focusAfterRemoval(container([a, b]).node, '.remove', 2, asElement(add));
  assert.deepEqual(focusedNames(a, b, add), ['b']);
});

test('a removed index past the end still focuses the last row', () => {
  const [a, b] = [button('a'), button('b')];
  const add = button('add');
  focusAfterRemoval(container([a, b]).node, '.remove', 9, asElement(add));
  assert.deepEqual(focusedNames(a, b, add), ['b']);
});

test('an emptied list focuses the fallback', () => {
  const add = button('add');
  focusAfterRemoval(container([]).node, '.remove', 0, asElement(add));
  assert.equal(add.focused, 1);
});

test('a null container focuses the fallback', () => {
  const add = button('add');
  focusAfterRemoval(null, '.remove', 0, asElement(add));
  assert.equal(add.focused, 1);
});

test('an emptied list with no fallback does nothing', () => {
  assert.doesNotThrow(() => focusAfterRemoval(container([]).node, '.remove', 0, null));
  assert.doesNotThrow(() => focusAfterRemoval(null, '.remove', 0, null));
});

test('queries the container with the given selector', () => {
  const a = button('a');
  const { node, queried } = container([a]);
  focusAfterRemoval(node, '[data-remove-milestone]', 0, null);
  assert.deepEqual(queried, ['[data-remove-milestone]']);
  assert.equal(a.focused, 1);
});
