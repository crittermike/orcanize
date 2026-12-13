import { useEffect, useState } from 'react';
import { UNDO_TOAST_MS } from './undoToast';

export function UndoToast({ id, message, onUndo, onDismiss }: {
  id: number;
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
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
    <div
      role="status"
      aria-live="polite"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className="fixed bottom-5 left-1/2 z-[100] flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-md bg-ink-900 py-1.5 pl-3.5 pr-1.5 text-[12.5px] text-white shadow-lg"
    >
      <span className="truncate">{message}</span>
      <button
        type="button"
        onClick={onUndo}
        className="rounded px-2 py-1 font-medium text-white/90 transition hover:bg-white/10 hover:text-white"
      >
        Undo
      </button>
    </div>
  );
}
