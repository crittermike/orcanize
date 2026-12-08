const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const hasIds = (v: unknown): v is { id: string }[] =>
  Array.isArray(v) && v.every(x => isObject(x) && typeof x.id === 'string');

/** Structural equality for JSON-like values; object key order doesn't matter. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a).filter(k => a[k] !== undefined);
    const otherKeys = Object.keys(b).filter(k => b[k] !== undefined);
    return keys.length === otherKeys.length && keys.every(k => deepEqual(a[k], b[k]));
  }
  return false;
}

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function rebaseById(base: { id: string }[], mine: { id: string }[], theirs: { id: string }[]) {
  const byId = (list: { id: string }[]) => new Map(list.map(x => [x.id, x]));
  const b = byId(base), m = byId(mine), t = byId(theirs);
  const merged = new Map<string, unknown>();
  for (const id of new Set([...t.keys(), ...m.keys(), ...b.keys()])) {
    const v = rebaseEdit(b.get(id), m.get(id), t.get(id));
    if (v !== undefined) merged.set(id, v);
  }
  // Keep my order when I reordered the items we both had, else theirs.
  const myOrder = mine.map(x => x.id).filter(id => b.has(id));
  const baseOrder = base.map(x => x.id).filter(id => m.has(id));
  const first = sameOrder(myOrder, baseOrder) ? theirs : mine;
  const second = first === mine ? theirs : mine;
  const out: unknown[] = [];
  const seen = new Set<string>();
  for (const { id } of [...first, ...second]) {
    if (seen.has(id) || !merged.has(id)) continue;
    seen.add(id);
    out.push(merged.get(id));
  }
  return out;
}

/**
 * Three-way merge of a local edit onto newer server state. `mine` was made from `base`;
 * `theirs` is what the server holds now. Parts only one side changed take that side's
 * value; arrays of `{ id }` items merge per item; where both changed a value, mine wins.
 */
export function rebaseEdit<T>(base: unknown, mine: T, theirs: unknown): T {
  if (deepEqual(mine, base)) return theirs as T;
  if (deepEqual(theirs, base)) return mine;
  if (isObject(base) && isObject(mine) && isObject(theirs)) {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = rebaseEdit(base[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out as T;
  }
  if (hasIds(base) && hasIds(mine) && hasIds(theirs)) return rebaseById(base, mine, theirs) as T;
  return mine;
}
