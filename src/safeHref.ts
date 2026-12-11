const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Returns `url` when it is an absolute http(s) or mailto URL, else `undefined`, so saved links can't render as `javascript:` or `data:` hrefs. */
export function safeHref(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (!SAFE_PROTOCOLS.has(parsed.protocol)) return undefined;
  // `https:example.com` parses, but as an href it resolves against the current page.
  if (parsed.protocol !== 'mailto:' && !/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed;
}
