import { FR_ID, PTO_ID, UNAVAILABLE_ID } from './capacityShared.ts';

export type SentinelPickTerms = { id: string; label: string; keywords: string[] };

/** The chart project picker's footer options and the words that find them from its filter. */
export const SENTINEL_PICK_TERMS: SentinelPickTerms[] = [
  { id: PTO_ID, label: 'PTO', keywords: ['pto', 'time off', 'vacation', 'holiday', 'leave'] },
  { id: FR_ID, label: 'FR', keywords: ['fr', 'first-responder', 'first responder', 'responder', 'on-call', 'on call', 'oncall', 'duty'] },
  { id: UNAVAILABLE_ID, label: 'N/A', keywords: ['n/a', 'unavailable', 'not available', 'available'] },
];

/** The footer option the picker's filter text names: its label, case-insensitively,
 * or the start (2+ characters) of one of its keywords. Null when none matches. */
export function matchSentinelPick(query: string): SentinelPickTerms | null {
  const needle = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!needle) return null;
  const byLabel = SENTINEL_PICK_TERMS.find(t => t.label.toLowerCase() === needle);
  if (byLabel) return byLabel;
  if (needle.length < 2) return null;
  return SENTINEL_PICK_TERMS.find(t => t.keywords.some(k => k.startsWith(needle))) ?? null;
}
