export function isGitHubUrl(href: string): boolean {
  try {
    return new URL(href).hostname === 'github.com';
  } catch {
    return false;
  }
}

/** Accessible name of a ↗ button opening a project's or milestone's link. */
export function openLinkLabel(name: string, href: string): string {
  return isGitHubUrl(href) ? `Open ${name} on GitHub` : `Open ${name} link`;
}

/** Tooltip of a ↗ button: the link it opens. */
export function openLinkTitle(url: string): string {
  return `Open ${url}`;
}
