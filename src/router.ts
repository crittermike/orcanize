import { useEffect, useState } from 'react';

/** Returns the current pathname; updates on navigation. */
export function usePathname(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    window.addEventListener('app-navigate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('app-navigate', onPop);
    };
  }, []);
  return path;
}

/** Whether `pathname` (`/<slug>` or `/<slug>/p/<projectId>`) shows the plan at `slug`. */
export function isPlanPath(pathname: string, slug: string): boolean {
  return pathname.replace(/^\/+/, '').split('/')[0]?.toLowerCase() === slug;
}

/** Goes to `path`; with `replace`, the current history entry is replaced, so Back skips it. */
export function navigate(path: string, options?: { replace?: boolean }) {
  if (window.location.pathname !== path) {
    if (options?.replace) window.history.replaceState(null, '', path);
    else window.history.pushState(null, '', path);
    window.dispatchEvent(new Event('app-navigate'));
  }
}

/** True for a plain primary-button click that an in-app link should handle itself.
 *  Modified clicks (new tab/window, download) and other buttons are left to the browser. */
export function isPlainLeftClick(e: {
  button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean;
}): boolean {
  return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}

/** Swaps the plan slug (first path segment) in place, keeping the rest of the URL, without adding a history entry. */
export function replaceSlug(newSlug: string) {
  const { pathname, search, hash } = window.location;
  const rest = pathname.replace(/^\/+[^/]*/, '');
  window.history.replaceState(null, '', '/' + newSlug + rest + search + hash);
  window.dispatchEvent(new Event('app-navigate'));
}

export function searchParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/** Updates one query parameter in place, without adding a history entry. */
export function replaceSearchParam(name: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value == null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}
