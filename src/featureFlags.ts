/** Per-browser feature flags, stored as `ff:<name>` = '1' in localStorage. */
const key = (name: string) => `ff:${name}`;

export function featureEnabled(name: string): boolean {
  try {
    return localStorage.getItem(key(name)) === '1';
  } catch {
    return false;
  }
}

/** Turns on each flag named in `?ff=a,b` for this browser. */
export function enableFlagsFromSearch(search: string) {
  const raw = new URLSearchParams(search).get('ff');
  if (!raw) return;
  for (const name of raw.split(',').map(s => s.trim()).filter(Boolean)) {
    try {
      localStorage.setItem(key(name), '1');
    } catch {}
  }
}
