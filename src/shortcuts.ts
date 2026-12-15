export type UndoShortcuts = {
  undoTitle: string;
  redoTitle: string;
  undoKeys: string;
  redoKeys: string;
};

export function isApplePlatform(platform: string | undefined | null): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform ?? '');
}

export function browserPlatform(): string {
  if (typeof navigator === 'undefined') return '';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return nav.userAgentData?.platform || nav.platform || '';
}

export function undoShortcuts(apple: boolean): UndoShortcuts {
  return apple
    ? { undoTitle: 'Undo (⌘Z)', redoTitle: 'Redo (⇧⌘Z)', undoKeys: 'Meta+Z', redoKeys: 'Meta+Shift+Z' }
    : { undoTitle: 'Undo (Ctrl+Z)', redoTitle: 'Redo (Ctrl+Y)', undoKeys: 'Control+Z', redoKeys: 'Control+Y Control+Shift+Z' };
}

export function copyShortcut(apple: boolean): string {
  return apple ? '⌘C' : 'Ctrl+C';
}

// The letter a shortcut was typed with. Latin layouts (QWERTY, AZERTY, Dvorak…) use the
// typed key; other layouts (Cyrillic, Greek, Hebrew…) fall back to the physical key,
// like native text fields do.
export function shortcutKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const key = e.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return key;
  const m = /^Key([A-Z])$/.exec(e.code ?? '');
  return m ? m[1].toLowerCase() : key;
}
