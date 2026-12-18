import { useEffect, useRef } from 'react';
import { useModalFocus } from './useModalFocus';
import { isPlainEscape } from './ime';
import { browserPlatform, copyShortcut, isApplePlatform } from './shortcuts';

const COPY_SHORTCUT = copyShortcut(isApplePlatform(browserPlatform()));

/** Shown when the clipboard can't be written: the plan's Markdown in a
 *  read-only textarea, selected so Ctrl/Cmd+C copies it with its line breaks. */
export function CopyMarkdownDialog({ markdown, onClose }: { markdown: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  useModalFocus(dialogRef);
  // Focus and select after useModalFocus has recorded the opener, so closing returns focus there.
  useEffect(() => {
    const text = textRef.current;
    if (!text) return;
    text.focus();
    text.select();
    text.scrollTop = 0;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (isPlainEscape(e)) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] print:hidden flex items-center justify-center bg-backdrop/40 dark:bg-backdrop/60 p-6 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="copy-markdown-title"
        aria-describedby="copy-markdown-hint"
        tabIndex={-1}
        className="flex max-h-full w-full max-w-2xl flex-col rounded-2xl border border-ink-200 bg-white p-6 shadow-2xl shadow-backdrop/30 outline-none"
      >
        <h2 id="copy-markdown-title" className="text-[16px] font-semibold text-ink-900">Copy plan markdown</h2>
        <p id="copy-markdown-hint" className="mt-1 text-[12.5px] text-ink-500">
          Your browser didn't allow copying automatically. The Markdown is selected — press {COPY_SHORTCUT} to copy it.
        </p>
        <textarea
          ref={textRef}
          readOnly
          value={markdown}
          aria-label="Plan markdown"
          spellCheck={false}
          className="mt-3 h-80 min-h-0 w-full resize-y rounded-lg border border-ink-300 bg-ink-50 px-3 py-2 font-mono text-[12px] text-ink-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
        />
        <div className="mt-5 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 text-[12.5px] font-semibold text-[#fff] shadow-sm transition hover:bg-[#6d28d9] active:scale-[0.99]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
