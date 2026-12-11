const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Returns `url` when it is an absolute http(s) or mailto URL, else `undefined`, so saved links can't render as `javascript:` or `data:` hrefs. */
export function safeHref(url: string | undefined | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }
  return SAFE_PROTOCOLS.has(parsed.protocol) ? trimmed : undefined;
}
