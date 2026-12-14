/** Smallest gap kept between a popover and any viewport edge. */
export const VIEWPORT_MARGIN = 8;

export interface PopoverPlacement {
  top: number;
  left: number;
  /** The popover's width: its own width, or the viewport's (less margins) when narrower. */
  width: number;
  /** The popover's height limit: its own height, or the viewport's when shorter. */
  maxHeight: number;
}

/**
 * Places a fixed popover of `width` × `height` next to `rect`: below it when it
 * fits, else above it when that fits, else pinned to the viewport's bottom
 * margin. The result always stays at least `VIEWPORT_MARGIN` from every edge:
 * a popover taller than the viewport gets a smaller `maxHeight` and scrolls,
 * and one wider than the viewport gets a smaller `width`.
 */
export function placePopover(
  rect: { top: number; bottom: number; left: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  gap: number,
  leftOffset = 0,
): PopoverPlacement {
  const m = VIEWPORT_MARGIN;
  const maxHeight = Math.max(0, Math.min(size.height, viewport.height - 2 * m));
  let top = rect.bottom + gap;
  if (top + maxHeight > viewport.height - m) {
    const above = rect.top - gap - maxHeight;
    top = above >= m ? above : Math.max(m, viewport.height - m - maxHeight);
  }
  const width = Math.max(0, Math.min(size.width, viewport.width - 2 * m));
  let left = rect.left + leftOffset;
  if (left + width > viewport.width - m) left = viewport.width - m - width;
  if (left < m) left = m;
  return { top, left, width, maxHeight };
}
