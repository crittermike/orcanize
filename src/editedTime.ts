const DAY_MS = 86_400_000;

// When a plan was last edited by anyone (`updated_at`), for the Home page's recent plans.
export function editedLabel(ms: number, now = Date.now()): string {
  const diff = now - ms;
  if (diff < 60_000) return 'Edited just now';
  if (diff < 3600_000) return `Edited ${Math.floor(diff / 60_000)}m ago`;
  if (diff < DAY_MS) return `Edited ${Math.floor(diff / 3600_000)}h ago`;
  if (diff < 7 * DAY_MS) return `Edited ${Math.floor(diff / DAY_MS)}d ago`;
  return `Edited ${editedDate(ms, now)}`;
}

// Written out like ship dates ("Nov 18", or "Nov 18, 2025" outside `now`'s year), not the browser's numeric locale date.
function editedDate(ms: number, now: number): string {
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

// How long ago something happened, in the same short units as `editedLabel`
// ("just now", "12m ago", "3h ago", "2d ago"); used by the scope view.
export function timeAgo(ms: number, now: number): string {
  const diff = now - ms;
  if (diff < 60_000) return 'just now';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < DAY_MS) return `${Math.floor(diff / 3600_000)}h ago`;
  return `${Math.floor(diff / DAY_MS)}d ago`;
}

export const editedTitle = (ms: number) => `Last edited ${new Date(ms).toLocaleString()}`;
