export const DEMO_ISSUE_NOTE = 'Demo issue: opens on GitHub once real data is connected';

/** Tooltip for a scope row's issue link: the full title (rows truncate it), then where the link goes. */
export function issueLinkTitle(issue: { number: number; title: string }, demo: boolean): string {
  const title = issue.title.trim();
  const heading = title ? `#${issue.number} ${title}` : `#${issue.number}`;
  return `${heading}\n${demo ? DEMO_ISSUE_NOTE : 'Open on GitHub'}`;
}
