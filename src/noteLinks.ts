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

/** The first `[label](url)` link in `s`, where url is http(s) or mailto and may hold balanced parentheses. */
export function findMarkdownLink(s: string): LinkMatch | null {
  const re = /\[([^\]\n]+)\]\((?=https?:\/\/|mailto:)/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const from = m.index + m[0].length;
    const close = readTarget(s, from);
    if (close === null || close === from) continue;
    return { start: m.index, end: close + 1, label: m[1], href: s.slice(from, close) };
  }
  return null;
}

const count = (s: string, c: string) => s.split(c).length - 1;

/** The first bare http(s) or www. URL in `s`, without trailing punctuation or an unbalanced closing `)`. */
export function findBareUrl(s: string): LinkMatch | null {
  const re = /(https?:\/\/[^\s<>"'\]]+|www\.[^\s<>"'\]]+)/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    let url = m[1];
    for (;;) {
      if (/[.,;:!?]$/.test(url)) url = url.slice(0, -1);
      else if (url.endsWith(')') && count(url, ')') > count(url, '(')) url = url.slice(0, -1);
      else break;
    }
    if (!/^(https?:\/\/|www\.)./.test(url)) continue;
    return {
      start: m.index,
      end: m.index + url.length,
      label: url,
      href: url.startsWith('http') ? url : `https://${url}`,
    };
  }
  return null;
}
