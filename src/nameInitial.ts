type GraphemeSegmenter = { segment(text: string): Iterable<{ segment: string }> };
type SegmenterConstructor = new (locales?: string, options?: { granularity: 'grapheme' }) => GraphemeSegmenter;

const Segmenter = (Intl as unknown as { Segmenter?: SegmenterConstructor }).Segmenter;
const graphemes = Segmenter ? new Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** A name's first whole character, uppercased (an emoji, flag or ZWJ sequence stays whole), or `'·'` when the name is blank. */
export function nameInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '·';
  let first: string | undefined;
  if (graphemes) {
    for (const { segment } of graphemes.segment(trimmed)) {
      first = segment;
      break;
    }
  }
  const initial = first ?? Array.from(trimmed)[0];
  const upper = initial.toUpperCase();
  // Some characters uppercase to several letters (ß → SS, ﬁ → FI); keep those as typed.
  return upper.length > initial.length ? initial : upper;
}
