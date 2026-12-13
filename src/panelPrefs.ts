export type PanelPrefs = { collapsed: boolean; height: number };

export const DEFAULT_PANEL: PanelPrefs = { collapsed: false, height: 320 };

export function parsePanelPrefs(raw: string | null): PanelPrefs {
  if (!raw) return DEFAULT_PANEL;
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === 'object') {
      const { collapsed, height } = v as Record<string, unknown>;
      if (typeof collapsed === 'boolean' && typeof height === 'number' && Number.isFinite(height)) {
        return { collapsed, height };
      }
    }
  } catch {}
  return DEFAULT_PANEL;
}
