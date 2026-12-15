export const DARK_MODE_KEY = 'gantt-maker-dark-v1';

type ReadableStorage = Pick<Storage, 'getItem'>;

export function readDarkMode(storage?: ReadableStorage): boolean {
  try {
    // Reading `localStorage` itself throws a SecurityError when storage is blocked.
    return (storage ?? globalThis.localStorage)?.getItem(DARK_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function applyDarkMode(root: Pick<Element, 'classList'>, on: boolean): void {
  root.classList.toggle('dark', on);
}
