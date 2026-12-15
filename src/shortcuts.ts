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
