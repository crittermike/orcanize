export const DARK_MODE_KEY = 'gantt-maker-dark-v1';

type ReadableStorage = Pick<Storage, 'getItem'>;

export function readDarkMode(storage: ReadableStorage | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(DARK_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function applyDarkMode(root: Pick<Element, 'classList'>, on: boolean): void {
  root.classList.toggle('dark', on);
}
