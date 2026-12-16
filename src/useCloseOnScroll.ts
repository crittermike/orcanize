import { useEffect, useRef } from 'react';

/**
 * Closes a fixed popover when anything outside it scrolls (the chart pane or
 * the window), since it's placed once at its trigger and would otherwise drift
 * away from the cell it belongs to. Scrolling inside the popover keeps it open.
 */
export function useCloseOnScroll(
  ref: React.RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    // Scroll events fire on the next frame, so one from a scroll before the
    // popover opened (e.g. the trigger scrolled into view) can arrive after.
    let armed = false;
    const frame = requestAnimationFrame(() => { armed = true; });
    const onScroll = (e: Event) => {
      if (!armed) return;
      const t = e.target;
      if (t instanceof Node && ref.current?.contains(t)) return;
      closeRef.current();
    };
    // Scroll events don't bubble; the capture phase sees every element's.
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [ref]);
}
