/* Minimal per-browser feature flags. A flag is on when localStorage['ff:<name>'] is '1'.
 * Visiting any page with ?ff=<name> turns it on in this browser; ?ff=-<name> turns it off. */

export type FeatureFlag = 'release-ics' | 'allocation-csv' | 'work-after-ship';

const storageKey = (flag: string) => `ff:${flag}`;

/** Apply ?ff= values from a query string to storage. */
export function applyFlagParams(search: string, storage: Pick<Storage, 'setItem' | 'removeItem'>): void {
  for (const raw of new URLSearchParams(search).getAll('ff')) {
    for (const part of raw.split(',')) {
      const name = part.trim();
      if (!name) continue;
      try {
        if (name.startsWith('-')) storage.removeItem(storageKey(name.slice(1)));
        else storage.setItem(storageKey(name), '1');
      } catch { /* storage unavailable */ }
    }
  }
}

export function isFlagOn(flag: FeatureFlag, storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    // Reading globalThis.localStorage can itself throw when browser policy blocks storage.
    return (storage ?? globalThis.localStorage)?.getItem(storageKey(flag)) === '1';
  } catch {
    return false;
  }
}
