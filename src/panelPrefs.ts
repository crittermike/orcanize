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

export const PANEL_MIN_HEIGHT = 160;
export const PANEL_KEY_STEP = 24;

// The tallest the panel may be: the viewport minus room for the toolbar and chart.
export function panelMaxHeight(viewportHeight: number): number {
  return Math.max(PANEL_MIN_HEIGHT, viewportHeight - 220);
}

export function clampPanelHeight(height: number, viewportHeight: number): number {
  return Math.max(PANEL_MIN_HEIGHT, Math.min(panelMaxHeight(viewportHeight), height));
}
