/** Minimal per-browser feature flags. A flag is on when
 *  `localStorage['ff:<name>'] === '1'`. Visiting with `?ff=<name>` (a
 *  comma-separated list is fine) turns those flags on in this browser. */

type FlagStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function isFlagEnabled(name: string, search?: string, storage?: FlagStorage): boolean {
  try {
    const store = storage ?? window.localStorage;
    const query = search ?? window.location.search;
    const fromUrl = new URLSearchParams(query).getAll('ff').flatMap(v => v.split(',')).map(v => v.trim());
    if (fromUrl.includes(name)) store.setItem(`ff:${name}`, '1');
    return store.getItem(`ff:${name}`) === '1';
  } catch {
    return false;
  }
}
