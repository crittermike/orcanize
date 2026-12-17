import { useEffect, useRef, useState } from 'react';
import { UNDO_TOAST_MS } from './undoToast';

export function UndoToast({ id, message, onUndo, onDismiss }: {
  id: number;
  message: string;
  /** `focusReturn` is set when Undo was used with focus in the toast: the element focused before
   *  focus entered it (null if unknown), since the toast unmounts with its focused button. */
  onUndo: (focusReturn?: { from: HTMLElement | null }) => void;
  onDismiss: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const focusedFromRef = useRef<HTMLElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  // The timer pauses while the toast is hovered or focused, and restarts in full afterwards.
  useEffect(() => {
    if (paused) return;
    const t = window.setTimeout(onDismiss, UNDO_TOAST_MS);
    return () => window.clearTimeout(t);
  }, [id, onDismiss, paused]);

  return (
    // Not a live region: PlanView announces the message through its always-mounted status region,
    // which a screen reader reads reliably and without the Undo button.
    <div
      ref={rootRef}
      data-testid="undo-toast"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={e => {
        const from = e.relatedTarget;
        if (!e.currentTarget.contains(from as Node | null)) focusedFromRef.current = from instanceof HTMLElement ? from : null;
        setFocused(true);
      }}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className="flex max-w-full items-center gap-3 rounded-md bg-ink-900 py-1.5 pl-3.5 pr-1.5 text-[12.5px] text-white shadow-lg"
    >
      <span className="truncate" title={message}>{message}</span>
      <button
        type="button"
        onClick={() => {
          const hadFocus = !!rootRef.current?.contains(document.activeElement);
          onUndo(hadFocus ? { from: focusedFromRef.current } : undefined);
        }}
        className="rounded px-2 py-1 font-medium text-white/90 transition hover:bg-white/10 hover:text-white"
      >
        Undo
      </button>
    </div>
  );
}
