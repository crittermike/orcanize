import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveCapacity, WEEKS_PER_EM } from '../src/capacityShared.ts';
import { escapeMd, escapeMdText, exportPlanMarkdown } from '../src/exportMarkdown.ts';
import type { PlanState, Project } from '../src/types.ts';

const state = (overrides: Partial<PlanState> = {}): PlanState => ({
  title: 'Q3 plan',
  people: [],
  projects: [],
  iterations: [],
  assignments: [],
  ...overrides,
});

const project = (id: string, overrides: Partial<Project> = {}): Project => ({
  id,
  name: `Project ${id}`,
  color: '#000000',
  ...overrides,
} as Project);

const exportOf = (s: PlanState, active: Project[] = [], descoped: Project[] = []) =>
  exportPlanMarkdown(s, deriveCapacity(s), active, descoped);

test('escapeMd escapes pipes and flattens newlines', () => {
  assert.equal(escapeMd('a|b\nc'), 'a\\|b c');
  assert.equal(escapeMd('a\r\nb'), 'a b');
  assert.equal(escapeMd('a\rb'), 'a b');
});

test('escapeMd escapes backslashes so an escaped pipe stays in its cell', () => {
  assert.equal(escapeMd('a\\|b'), 'a\\\\\\|b');
  assert.equal(escapeMd('C:\\x'), 'C:\\\\x');
  const row = `| 1 | ${escapeMd('a\\|b')} | x |`;
  // A pipe separates cells unless an odd number of backslashes precedes it.
  const separators = row.match(/(?<!\\)(?:\\\\)*\|/g) ?? [];
  assert.equal(separators.length, 4);
});

test('unconfigured quarter omits quarter setup and shows empty committed section', () => {
  const md = exportOf(state({ title: '  ' }));
  const lines = md.split('\n');

  assert.equal(lines[0], '# Untitled plan');
  assert.equal(lines[2], '**Capacity:** not set up  ·  **Committed:** 0 EM');
  assert.ok(!md.includes('## Quarter setup'));
  assert.match(md, /## Committed\n_None yet\._/);
  assert.ok(!md.includes('## Milestones'));
  assert.ok(!md.includes('## Descoped'));
});

test('unconfigured quarter shows committed EM without a capacity number or gap', () => {
  const p = project('p1', { estimateEM: 6 });
  const md = exportOf(state({ projects: [p] }), [p]);
  assert.equal(md.split('\n')[2], '**Capacity:** not set up  ·  **Committed:** 6 EM');
  assert.ok(!md.includes('**Gap:**'));
});

test('unconfigured quarter keeps two decimals on the Committed total', () => {
  const p = project('p1', { estimateEM: 0.25 });
  const md = exportOf(state({ projects: [p] }), [p]);
  assert.equal(md.split('\n')[2], '**Capacity:** not set up  ·  **Committed:** 0.25 EM');
});

test('configured quarter keeps the capacity and gap line', () => {
  const p = project('p1', { estimateEM: 6 });
  const s = state({
    projects: [p],
    quarter: { engineers: 1, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [] },
  });
  assert.equal(exportOf(s, [p]).split('\n')[2], '**Capacity:** 3 EM  ·  **Committed:** 6 EM  ·  **Gap:** -3 EM');
});

test('the Committed total keeps two decimals, like the rows it sums', () => {
  const p = project('p1', { estimateEM: 0.25 });
  const s = state({
    projects: [p],
    quarter: { engineers: 2, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [] },
  });
  assert.equal(exportOf(s, [p]).split('\n')[2], '**Capacity:** 6 EM  ·  **Committed:** 0.25 EM  ·  **Gap:** +5.75 EM');
});

test('a tiny non-zero gap exports as <0.01 with its sign, never 0 or +0', () => {
  const quarter = {
    engineers: 2,
    weeksInQuarter: 12,
    firstResponderWeeks: 2,
    weeksPerEM: WEEKS_PER_EM,
    buffers: [{ id: 'b1', label: 'Meetings', pct: 10 }],
  };
  const gapLine = (estimates: number[]) => {
    const ps = estimates.map((e, i) => project(`p${i}`, { estimateEM: e }));
    return exportOf(state({ projects: ps, quarter }), ps).split('\n')[2];
  };
  assert.equal(gapLine([3, 1.953]), '**Capacity:** 4.95 EM  ·  **Committed:** 4.95 EM  ·  **Gap:** -<0.01 EM');
  assert.equal(gapLine([3, 1.947]), '**Capacity:** 4.95 EM  ·  **Committed:** 4.95 EM  ·  **Gap:** +<0.01 EM');
  assert.equal(gapLine([3, 2]), '**Capacity:** 4.95 EM  ·  **Committed:** 5 EM  ·  **Gap:** -0.05 EM');
  assert.equal(gapLine([3, 1]), '**Capacity:** 4.95 EM  ·  **Committed:** 4 EM  ·  **Gap:** +0.95 EM');
});

test('configured quarter lists setup, first-responder weeks only when > 0, and buffers', () => {
  const base = {
    engineers: 4,
    weeksInQuarter: 12,
    weeksPerEM: WEEKS_PER_EM,
    buffers: [
      { id: 'b1', label: 'Meetings', pct: 10 },
      { id: 'b2', label: 'Support', pct: 5, note: ' On-call ' },
    ],
  };
  const withFR = exportOf(state({ quarter: { ...base, firstResponderWeeks: 3 } }));
  assert.match(withFR, /## Quarter setup\n- Engineers: 4\n- Weeks in quarter: 12\n- First responder weeks: 3\n- Weeks per EM: 4\n/);
  assert.match(withFR, /- Buffers:\n {2}- Meetings: 10%\n {2}- Support: 5% — On-call\n/);

  const fractional = exportOf(state({
    quarter: { ...base, firstResponderWeeks: 0, buffers: [{ id: 'b1', label: 'Meetings', pct: 33.33 }, { id: 'b2', label: 'Support', pct: 12.5 }] },
  }));
  assert.match(fractional, /- Buffers:\n {2}- Meetings: 33.33%\n {2}- Support: 12.5%\n/);

  const noFR = exportOf(state({ quarter: { ...base, firstResponderWeeks: 0, buffers: [] } }));
  assert.ok(noFR.includes('## Quarter setup'));
  assert.ok(!noFR.includes('First responder weeks'));
  assert.ok(!noFR.includes('- Buffers:'));
});

test('engineers keep quarter steps like 2.25 instead of rounding to one decimal', () => {
  const quarter = { weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [] };
  assert.match(exportOf(state({ quarter: { ...quarter, engineers: 2.25 } })), /- Engineers: 2\.25\n/);
  assert.match(exportOf(state({ quarter: { ...quarter, engineers: 2.5 } })), /- Engineers: 2\.5\n/);
  assert.match(exportOf(state({ quarter: { ...quarter, engineers: 2 } })), /- Engineers: 2\n/);
});

test('buffers use the Quarter setup row names: blank labels fall back, padding is trimmed', () => {
  const quarter = {
    engineers: 4,
    weeksInQuarter: 12,
    firstResponderWeeks: 0,
    weeksPerEM: WEEKS_PER_EM,
    buffers: [
      { id: 'b1', label: '', pct: 5 },
      { id: 'b2', label: '  On-call ', pct: 10, note: 'x' },
    ],
  };
  const md = exportOf(state({ quarter }));
  assert.match(md, /- Buffers:\n {2}- buffer 1: 5%\n {2}- On-call: 10% — x\n/);
});

test('a multi-line engineers note stays nested under the Engineers bullet', () => {
  const quarter = { engineers: 4, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [] };
  const md = exportOf(state({ quarter: { ...quarter, engineersNote: 'Changes:\r\n- Sofia ramp 0.75\n\n  \n# Steve off-team\n' } }));
  assert.match(
    md,
    /- Engineers: 4\n {2}- Changes:\n {4}- Sofia ramp 0\.75\n {4}# Steve off-team\n- Weeks in quarter: 12\n/,
  );
  assert.ok(!/^#[^#]/m.test(md.split('\n').slice(1).join('\n')));

  const single = exportOf(state({ quarter: { ...quarter, engineersNote: '  Sofia ramps up  ' } }));
  assert.match(single, /- Engineers: 4\n {2}- Sofia ramps up\n- Weeks in quarter: 12\n/);
});

test('committed rows use planned weeks / WEEKS_PER_EM, dash for missing estimate, and escape cells', () => {
  const a = project('a', { name: 'Pipe | name', estimateEM: 2, notes: 'line1\nline2', releaseDate: '2026-09-01' });
  const b = project('b');
  const s = state({
    projects: [a, b],
    iterations: [{ id: 'it1', startDate: '2026-07-06' }],
    assignments: [
      { id: 'x1', personId: 'p1', weekId: 'it1:0', projectId: 'a' },
      { id: 'x2', personId: 'p1', weekId: 'it1:1', projectId: 'a' },
    ],
  });
  const md = exportOf(s, [a, b]);

  const planned = deriveCapacity(s).plannedByProject.a / WEEKS_PER_EM;
  assert.equal(planned, 0.5);
  assert.ok(md.includes('| 1 | Pipe \\| name | — | 2 | 0.5 | 2026-09-01 | line1 line2 |'));
  assert.ok(md.includes('| 2 | Project b | — | — | 0 | — |  |'));
  assert.ok(!md.includes('_None yet._'));
});

test('project estimates and planned EM keep two decimals, like the editor shows them', () => {
  const a = project('a', { estimateEM: 0.25 });
  const d = project('d', { estimateEM: 1.75, descoped: true });
  const s = state({
    projects: [a, d],
    iterations: [{ id: 'it1', startDate: '2026-07-06' }],
    assignments: [{ id: 'x1', personId: 'p1', weekId: 'it1:0', projectId: 'a' }],
  });
  const md = exportOf(s, [a], [d]);
  assert.ok(md.includes('| 1 | Project a | — | 0.25 | 0.25 | — |  |'));
  assert.ok(md.includes('| 1 | Project d | — | 1.75 | — |  |'));
  assert.match(md, /\*\*Committed:\*\* 0\.25 EM/);
});

test('milestones and descoped sections appear only when they have rows', () => {
  const a = project('a', {
    milestones: [
      { id: 'm1', name: 'Beta | 1', releaseDate: '2026-08-01' },
      { id: 'm2', name: 'GA' },
    ],
  });
  const d = project('d', { name: 'Dropped', estimateEM: 1.5, descoped: true, notes: 'n|o' });
  const md = exportOf(state({ projects: [a, d] }), [a], [d]);

  assert.match(md, /## Milestones\n\| Project \| Milestone \| Ship date \|\n/);
  assert.ok(md.includes('| Project a | Beta \\| 1 | 2026-08-01 |'));
  assert.ok(md.includes('| Project a | GA | — |'));
  assert.match(md, /## Descoped\n/);
  assert.ok(md.includes('| 1 | Dropped | — | 1.5 | — | n\\|o |'));

  const none = exportOf(state({ projects: [project('a')] }), [project('a')]);
  assert.ok(!none.includes('## Milestones'));
  assert.ok(!none.includes('## Descoped'));
});

test('blank project names are written as "Untitled project" in every table', () => {
  const a = project('a', { name: '   ', milestones: [{ id: 'm1', name: 'M1', releaseDate: '2026-12-18' }] });
  const d = project('d', { name: '', descoped: true });
  const md = exportOf(state({ projects: [a, d] }), [a], [d]);

  assert.ok(md.includes('| 1 | Untitled project | — | — | 0 | — |  |'));
  assert.ok(md.includes('| Untitled project | M1 | 2026-12-18 |'));
  assert.ok(md.includes('| 1 | Untitled project | — | — | — |  |'));
});

test('nonblank project names are exported unchanged', () => {
  const a = project('a', { name: ' Project A ' });
  const md = exportOf(state({ projects: [a] }), [a], []);

  assert.ok(md.includes('| 1 |  Project A  | — | — | 0 | — |  |'));
});

test('escapeMdText escapes Markdown punctuation and HTML brackets in names, and flattens newlines', () => {
  assert.equal(escapeMdText('Migrate <Widget> API'), 'Migrate \\<Widget\\> API');
  assert.equal(escapeMdText('Ship *v2* and __init__'), 'Ship \\*v2\\* and \\_\\_init\\_\\_');
  assert.equal(escapeMdText('[a](b) `c` ~d~ #1 R&D x|y C:\\z'), '\\[a\\](b) \\`c\\` \\~d\\~ \\#1 R\\&D x\\|y C:\\\\z');
  assert.equal(escapeMdText('a\r\nb\nc'), 'a b c');
});

test('names are escaped in every table, the title and buffers, while notes keep their Markdown', () => {
  const a = project('a', {
    name: 'Migrate <Widget> API',
    notes: 'see **this**',
    milestones: [{ id: 'm1', name: 'Ship *v2*', releaseDate: '2026-12-18' }],
  });
  const d = project('d', { name: 'Drop __init__', descoped: true });
  const quarter = {
    engineers: 1, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM,
    buffers: [{ id: 'b1', label: '<On-call>', pct: 10 }],
  };
  const md = exportOf(state({ title: 'Q3 *plan*', projects: [a, d], quarter }), [a], [d]);

  assert.equal(md.split('\n')[0], '# Q3 \\*plan\\*');
  assert.ok(md.includes('  - \\<On-call\\>: 10%'));
  assert.ok(md.includes('| 1 | Migrate \\<Widget\\> API | — | — | 0 | — | see **this** |'));
  assert.ok(md.includes('| Migrate \\<Widget\\> API | Ship \\*v2\\* | 2026-12-18 |'));
  assert.ok(md.includes('| 1 | Drop \\_\\_init\\_\\_ | — | — | — |  |'));
});

test('committed and descoped rows name the project DRI, or — without one', () => {
  const people = [
    { id: 'u1', name: 'Ada *Lovelace*' },
    { id: 'u2', name: '  ' },
  ];
  const withDri = project('a', { driId: 'u1' });
  const blankDri = project('b', { driId: 'u2' });
  const none = project('c');
  const gone = project('d', { driId: 'removed' });
  const dropped = project('e', { driId: 'u1', descoped: true });
  const s = state({ people, projects: [withDri, blankDri, none, gone, dropped] });
  const md = exportOf(s, [withDri, blankDri, none, gone], [dropped]);
  assert.ok(md.includes('| # | Project | DRI | EM est | EM planned | Release date | Notes |'));
  assert.ok(md.includes('| 1 | Project a | Ada \\*Lovelace\\* | — | 0 | — |  |'));
  assert.ok(md.includes('| 2 | Project b | Unnamed person | — | 0 | — |  |'));
  assert.ok(md.includes('| 3 | Project c | — | — | 0 | — |  |'));
  assert.ok(md.includes('| 4 | Project d | — | — | 0 | — |  |'));
  assert.ok(md.includes('| # | Project | DRI | EM est | Release date | Notes |'));
  assert.ok(md.includes('| 1 | Project e | Ada \\*Lovelace\\* | — | — |  |'));
});

test('iteration goals get an Iterations table after quarter setup, numbered like the chart', () => {
  const s = state({
    iterations: [
      { id: 'i1', startDate: '2026-01-05', goal: 'Ship beta' },
      { id: 'i2', startDate: '2026-01-19' },
      { id: 'i3', startDate: '2026-02-02', goal: '  A | B\nthen C  ' },
      { id: 'i4', startDate: '2026-12-28', goal: 'Wrap up' },
    ],
    quarter: { engineers: 2, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: WEEKS_PER_EM, buffers: [] },
  });
  const md = exportPlanMarkdown(s, deriveCapacity(s), [], [], new Date(2026, 5, 1));
  assert.match(
    md,
    /## Iterations\n\| Iteration \| Dates \| Goal \|\n\|-+\|-+\|-+\|\n\| 1 \| Jan 5 – Jan 18 \| Ship beta \|\n\| 3 \| Feb 2 – Feb 15 \| A \\\| B then C \|\n\| 4 \| Dec 28 – Jan 10, 2027 \| Wrap up \|\n\n## Committed/,
  );
  assert.ok(md.indexOf('## Quarter setup') < md.indexOf('## Iterations'));
});

test('a plan without iteration goals exports no Iterations section', () => {
  const s = state({ iterations: [{ id: 'i1', startDate: '2026-01-05', goal: '   ' }, { id: 'i2', startDate: '2026-01-19' }] });
  assert.doesNotMatch(exportOf(s), /Iterations/);
});
