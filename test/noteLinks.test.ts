import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBareUrl, findMarkdownLink, plainNoteText } from '../src/noteLinks.ts';

const wiki = 'https://en.wikipedia.org/wiki/Mercury_(planet)';

test('findMarkdownLink keeps balanced parentheses in the URL', () => {
  const s = `[Mercury](${wiki}) x`;
  assert.deepEqual(findMarkdownLink(s), { start: 0, end: s.length - 2, label: 'Mercury', href: wiki });
  assert.equal(findMarkdownLink('[a](https://example.com/a) b')?.href, 'https://example.com/a');
  assert.equal(findMarkdownLink('[mail](mailto:a@example.com)')?.href, 'mailto:a@example.com');
});

test('findMarkdownLink skips links without a closing parenthesis or safe scheme', () => {
  assert.equal(findMarkdownLink('[a](https://example.com/a b)'), null);
  assert.equal(findMarkdownLink('[a](https://example.com/(a)'), null);
  assert.equal(findMarkdownLink('[a](javascript:alert(1))'), null);
  assert.equal(findMarkdownLink('[a](https://x.com/(a) [b](https://example.com/b)')?.href, 'https://example.com/b');
});

test('findBareUrl keeps balanced parentheses and drops an unbalanced trailing one', () => {
  assert.equal(findBareUrl(`See ${wiki} for info`)?.href, wiki);
  assert.equal(findBareUrl(`(see ${wiki})`)?.href, wiki);
  const s = '(see https://example.com/a)';
  assert.deepEqual(findBareUrl(s), { start: 5, end: s.length - 1, label: 'https://example.com/a', href: 'https://example.com/a' });
});

test('findBareUrl still trims trailing punctuation and adds https to www links', () => {
  assert.equal(findBareUrl('go to https://example.com/a.')?.href, 'https://example.com/a');
  assert.equal(findBareUrl(`read ${wiki}).`)?.href, wiki);
  assert.deepEqual(findBareUrl('www.example.com!'), { start: 0, end: 15, label: 'www.example.com', href: 'https://www.example.com' });
  assert.equal(findBareUrl('no links here'), null);
});

test('findBareUrl does not start a www. link inside a word or email address', () => {
  assert.equal(findBareUrl('mail bob@www.example.com'), null);
  assert.equal(findBareUrl('awww.example.com'), null);
  assert.equal(findBareUrl('éwww.example.com'), null);
  assert.equal(findBareUrl('a.www.example.com'), null);
  assert.equal(plainNoteText('mail bob@www.example.com'), 'mail bob@www.example.com');
  assert.deepEqual(findBareUrl('(www.example.com)'), { start: 1, end: 16, label: 'www.example.com', href: 'https://www.example.com' });
  assert.equal(findBareUrl('see www.example.com.')?.href, 'https://www.example.com');
  assert.equal(findBareUrl('bob@www.example.com or www.example.org')?.href, 'https://www.example.org');
  assert.equal(findBareUrl('https://example.com/www.x')?.href, 'https://example.com/www.x');
});

test('findBareUrl skips an empty candidate and finds a later URL on the line', () => {
  assert.equal(findBareUrl('Use https://... as a placeholder; docs at https://example.com/docs')?.href, 'https://example.com/docs');
  assert.equal(findBareUrl('just https://...'), null);
  assert.equal(findBareUrl('www.)https://example.com/x')?.href, 'https://example.com/x');
});

test('findBareUrl ends at the first unmatched ) so adjacent parenthesized links stay separate', () => {
  const s = '(https://example.com/a),(https://example.org/b)';
  const first = findBareUrl(s);
  assert.deepEqual(first, { start: 1, end: 22, label: 'https://example.com/a', href: 'https://example.com/a' });
  assert.equal(findBareUrl(s.slice(first!.end))?.href, 'https://example.org/b');
  assert.equal(findBareUrl(`https://example.com/a${')'.repeat(50000)}`)?.href, 'https://example.com/a');
});

test('links are found whatever the case of their scheme or www prefix', () => {
  assert.deepEqual(findBareUrl('Https://example.com/a.'), { start: 0, end: 21, label: 'Https://example.com/a', href: 'Https://example.com/a' });
  assert.equal(findBareUrl('see HTTPS://EXAMPLE.COM!')?.href, 'HTTPS://EXAMPLE.COM');
  assert.deepEqual(findBareUrl('Www.example.com'), { start: 0, end: 15, label: 'Www.example.com', href: 'https://Www.example.com' });
  assert.equal(findBareUrl(`(see ${wiki.replace('https', 'Https')})`)?.href, wiki.replace('https', 'Https'));
  assert.equal(findMarkdownLink('[Spec](Https://example.com) x')?.href, 'Https://example.com');
  assert.equal(findMarkdownLink('[Mail](MAILTO:a@b.co)')?.href, 'MAILTO:a@b.co');
  assert.equal(findMarkdownLink('[a](JavaScript:alert(1))'), null);
});

test('plainNoteText shows a note as its rendered text', () => {
  assert.equal(plainNoteText('Holiday [docs](https://example.com) **week**'), 'Holiday docs week');
  assert.equal(plainNoteText('*a* ~~b~~ `**c**` [**d**](https://x.io/(e))'), 'a b **c** d');
  assert.equal(plainNoteText('- one\n* [two](https://x.io)\nplain'), '• one\n• two\nplain');
});

test('plainNoteText leaves bare URLs and unmatched markers as typed', () => {
  assert.equal(plainNoteText('see https://x.io/a*b*c and 2 * 3'), 'see https://x.io/a*b*c and 2 * 3');
  assert.equal(plainNoteText('[broken](javascript:x) **'), '[broken](javascript:x) **');
});

test('findMarkdownLink links www. targets in any case to https', () => {
  assert.deepEqual(findMarkdownLink('Spec: [Design doc](www.example.com/doc)'), {
    start: 6,
    end: 39,
    label: 'Design doc',
    href: 'https://www.example.com/doc',
  });
  assert.equal(findMarkdownLink('[x](www.example.com)')?.href, 'https://www.example.com');
  assert.equal(findMarkdownLink('[x](WWW.example.com)')?.href, 'https://WWW.example.com');
  assert.equal(plainNoteText('[x](www.example.com)'), 'x');
  assert.equal(plainNoteText('Spec: [Design doc](www.example.com/doc)'), 'Spec: Design doc');
  assert.equal(findMarkdownLink('[x](www.)'), null);
  assert.equal(findMarkdownLink('[x](javascript:alert(1))'), null);
  assert.equal(findMarkdownLink('[x](//evil.com)'), null);
});
