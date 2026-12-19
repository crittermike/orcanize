export type LinkMatch = { start: number; end: number; label: string; href: string };

// Reads a link target from `s` at `from` up to the `)` that closes its `(`, keeping balanced pairs inside it.
function readTarget(s: string, from: number): number | null {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (/\s/.test(c)) return null;
    if (c === '(') depth++;
    else if (c === ')') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return null;
}

/** The first `[label](url)` link in `s`, where url is http(s), mailto or www. (given https://) in any case and may hold balanced parentheses. */
export function findMarkdownLink(s: string): LinkMatch | null {
  const re = /\[([^\]\n]+)\]\((?=https?:\/\/|mailto:|www\.[^\s()])/gi;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const from = m.index + m[0].length;
    const close = readTarget(s, from);
    if (close === null || close === from) continue;
    const target = s.slice(from, close);
    const href = /^www\./i.test(target) ? `https://${target}` : target;
    return { start: m.index, end: close + 1, label: m[1], href };
  }
  return null;
}

// The length of `url` up to its first unmatched `)`, so balanced pairs stay and an enclosing `)` is left out.
function balancedLength(url: string): number {
  let depth = 0;
  for (let i = 0; i < url.length; i++) {
    if (url[i] === '(') depth++;
    else if (url[i] === ')') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return url.length;
}

/** The first bare http(s) or www. URL in `s` (any case, since phones capitalize a note's first word), ending before an unmatched closing `)` and without trailing punctuation. A `www.` link doesn't start inside a word or address (`bob@www.example.com`, `awww.example.com`). */
export function findBareUrl(s: string): LinkMatch | null {
  const re = /(https?:\/\/[^\s<>"'\]]+|(?<![\p{L}\p{N}@._-])www\.[^\s<>"'\]]+)/giu;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const cut = balancedLength(m[1]);
    let end = cut;
    while (end > 0 && '.,;:!?'.includes(m[1][end - 1])) end--;
    const url = m[1].slice(0, end);
    if (!/^(https?:\/\/|www\.)./i.test(url)) {
      // Resume after the cut, so a URL following an unmatched `)` in this candidate is still found.
      re.lastIndex = m.index + Math.max(cut, 1);
      continue;
    }
    return {
      start: m.index,
      end: m.index + url.length,
      label: url,
      href: /^https?:\/\//i.test(url) ? url : `https://${url}`,
    };
  }
  return null;
}

type PlainMatch = { start: number; end: number; text: string };

// Mirrors the order and matching of the week notes' inline renderer in `src/Plan.tsx`, so ties resolve the same way.
function plainInline(s: string, noLinks: boolean): string {
  if (!s) return '';
  const finders: ((s: string) => PlainMatch | null)[] = [
    s => {
      const m = /`([^`\n]+)`/.exec(s);
      return m && { start: m.index, end: m.index + m[0].length, text: m[1] };
    },
    s => {
      if (noLinks) return null;
      const m = findMarkdownLink(s);
      return m && { start: m.start, end: m.end, text: plainInline(m.label, true) };
    },
    s => {
      const m = /\*\*([^*\n]+?)\*\*/.exec(s);
      return m && { start: m.index, end: m.index + m[0].length, text: plainInline(m[1], noLinks) };
    },
    s => {
      const m = /(?<!\*)\*([^*\n]+?)\*(?!\*)/.exec(s);
      return m && { start: m.index, end: m.index + m[0].length, text: plainInline(m[1], noLinks) };
    },
    s => {
      const m = /~~([^~\n]+?)~~/.exec(s);
      return m && { start: m.index, end: m.index + m[0].length, text: plainInline(m[1], noLinks) };
    },
    s => {
      if (noLinks) return null;
      const m = findBareUrl(s);
      return m && { start: m.start, end: m.end, text: m.label };
    },
  ];
  let first: PlainMatch | null = null;
  for (const find of finders) {
    const m = find(s);
    if (m && (!first || m.start < first.start)) first = m;
  }
  if (!first) return s;
  return s.slice(0, first.start) + first.text + plainInline(s.slice(first.end), noLinks);
}

/** A week note as the plain text its rendered Markdown shows: links become their labels, emphasis, strike and code markers are dropped, and bullets read "• ". */
export function plainNoteText(text: string): string {
  return text
    .split('\n')
    .map(line => {
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      return bullet ? `• ${plainInline(bullet[1], false)}` : plainInline(line, false);
    })
    .join('\n');
}
