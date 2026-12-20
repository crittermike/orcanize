import { bufferRowNames, fmtGap, fmtNum, type CapacityInfo } from './capacityShared.ts';
import { milestoneLabel } from './milestones.ts';
import { personLabel } from './personLabel.ts';
import { planLabel } from './planName.ts';
import { fmtReleaseDate } from './releaseDate.ts';
import type { PlanState, Project } from './types.ts';
import { shiftedDay } from './weeks.ts';

/** Escape a value for a Markdown table cell: backslashes and pipes are escaped, line endings (LF, CRLF, lone CR) become spaces. */
export function escapeMd(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r\n|\r|\n/g, ' ');
}

/** Escape a name (project, milestone, buffer, plan title) so GitHub shows it as typed: Markdown inline
 *  punctuation, HTML tag brackets and entity ampersands are backslash-escaped, line endings become spaces. */
export function escapeMdText(s: string): string {
  return s.replace(/[\\`*_[\]<>#~|&]/g, '\\$&').replace(/\r\n|\r|\n/g, ' ');
}

function projectName(p: Project): string {
  return escapeMdText(p.name.trim() ? p.name : 'Untitled project');
}

/** The project's DRI cell: the person's name, or — without a DRI (or one no longer in the plan). */
function driName(state: PlanState, p: Project): string {
  const dri = p.driId ? state.people.find((person) => person.id === p.driId) : undefined;
  return dri ? escapeMdText(personLabel(dri)) : '—';
}

/** An iteration's dates as the chart shows them: Monday of week 1 to Sunday of week 2 ("Jan 5 – Jan 18"),
 *  each with its year when it isn't `now`'s. */
function iterationDates(startDate: string, now: Date): string {
  const end = shiftedDay(startDate, 13);
  return end ? `${fmtReleaseDate(startDate, now)} – ${fmtReleaseDate(end, now)}` : fmtReleaseDate(startDate, now);
}

/** Render the plan as Markdown: capacity line, quarter setup, iteration goals, and the
 *  Committed / Milestones / Descoped tables. */
export function exportPlanMarkdown(
  state: PlanState,
  info: CapacityInfo,
  activeInitiatives: Project[],
  descopedInitiatives: Project[],
  now: Date = new Date(),
): string {
  const { quarter, capacityEM, demandEM, gap, hasConfiguredQuarter, plannedEMByProject } = info;
  const lines: string[] = [];
  const title = escapeMdText(planLabel(state.title));
  lines.push(`# ${title}`);
  lines.push('');
  // Without a quarter, capacity is unknown rather than zero, so there's no gap to report.
  lines.push(
    hasConfiguredQuarter
      ? `**Capacity:** ${fmtNum(capacityEM, 2)} EM  ·  **Committed:** ${fmtNum(demandEM, 2)} EM  ·  ` +
          `**Gap:** ${gap < 0 ? '-' : '+'}${fmtGap(gap)} EM`
      : `**Capacity:** not set up  ·  **Committed:** ${fmtNum(demandEM, 2)} EM`,
  );
  lines.push('');

  if (hasConfiguredQuarter) {
    lines.push('## Quarter setup');
    lines.push(`- Engineers: ${fmtNum(quarter.engineers, 2)}`);
    const noteLines = (quarter.engineersNote ?? '')
      .split(/\r\n|\r|\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '');
    // Later lines are indented so the whole note stays inside the nested bullet.
    noteLines.forEach((l, i) => lines.push(i === 0 ? `  - ${l.trim()}` : `    ${l}`));
    lines.push(`- Weeks in quarter: ${quarter.weeksInQuarter}`);
    if (quarter.firstResponderWeeks > 0) lines.push(`- First responder weeks: ${quarter.firstResponderWeeks}`);
    lines.push(`- Weeks per EM: ${quarter.weeksPerEM}`);
    if (quarter.buffers.length > 0) {
      lines.push('- Buffers:');
      const names = bufferRowNames(quarter.buffers);
      quarter.buffers.forEach((b, i) => {
        const note = b.note?.trim() ? ` — ${b.note.trim()}` : '';
        lines.push(`  - ${escapeMdText(names[i])}: ${fmtNum(b.pct, 2)}%${note}`);
      });
    }
    lines.push('');
  }

  const goalRows = state.iterations
    .map((it, i) => ({ number: i + 1, it, goal: it.goal?.trim() ?? '' }))
    .filter((r) => r.goal !== '');
  if (goalRows.length > 0) {
    lines.push('## Iterations');
    lines.push('| Iteration | Dates | Goal |');
    lines.push('|-----------|-------|------|');
    for (const { number, it, goal } of goalRows) {
      lines.push(`| ${number} | ${iterationDates(it.startDate, now)} | ${escapeMd(goal)} |`);
    }
    lines.push('');
  }

  lines.push('## Committed');
  if (activeInitiatives.length === 0) {
    lines.push('_None yet._');
  } else {
    lines.push('| # | Project | DRI | EM est | EM planned | Release date | Notes |');
    lines.push('|---|---------|-----|-------:|-----------:|--------------|-------|');
    activeInitiatives.forEach((p, i) => {
      const est = p.estimateEM != null ? fmtNum(p.estimateEM, 2) : '—';
      const plannedEMVal = plannedEMByProject[p.id] ?? 0;
      const planned = plannedEMVal > 0 ? fmtNum(plannedEMVal, 2) : '0';
      const releaseDate = p.releaseDate ? escapeMd(p.releaseDate) : '—';
      const notes = p.notes ? escapeMd(p.notes) : '';
      lines.push(`| ${i + 1} | ${projectName(p)} | ${driName(state, p)} | ${est} | ${planned} | ${releaseDate} | ${notes} |`);
    });
  }
  lines.push('');

  const milestoneRows = activeInitiatives.flatMap(p =>
    (p.milestones ?? []).map(m => ({ project: p, milestone: m })),
  );
  if (milestoneRows.length > 0) {
    lines.push('## Milestones');
    lines.push('| Project | Milestone | Ship date |');
    lines.push('|---------|-----------|-----------|');
    for (const { project, milestone } of milestoneRows) {
      const shipDate = milestone.releaseDate ? escapeMd(milestone.releaseDate) : '—';
      lines.push(`| ${projectName(project)} | ${escapeMdText(milestoneLabel(milestone))} | ${shipDate} |`);
    }
    lines.push('');
  }

  if (descopedInitiatives.length > 0) {
    lines.push('## Descoped');
    lines.push('| # | Project | DRI | EM est | Release date | Notes |');
    lines.push('|---|---------|-----|-------:|--------------|-------|');
    descopedInitiatives.forEach((p, i) => {
      const est = p.estimateEM != null ? fmtNum(p.estimateEM, 2) : '—';
      const releaseDate = p.releaseDate ? escapeMd(p.releaseDate) : '—';
      const notes = p.notes ? escapeMd(p.notes) : '';
      lines.push(`| ${i + 1} | ${projectName(p)} | ${driName(state, p)} | ${est} | ${releaseDate} | ${notes} |`);
    });
    lines.push('');
  }

  return lines.join('\n');
}
