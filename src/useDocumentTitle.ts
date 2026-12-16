import { useEffect } from 'react';

export const APP_TITLE = 'Orcanize';

/** Sets the browser tab to `<title> — Orcanize` while mounted, back to "Orcanize" on unmount. */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = `${title} — ${APP_TITLE}`;
    return () => { document.title = APP_TITLE; };
  }, [title]);
}
