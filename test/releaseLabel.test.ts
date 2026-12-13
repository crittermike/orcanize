import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeRelease } from '../src/releaseLabel.ts';
import type { ScheduledRelease } from '../src/milestones.ts';
import type { Project } from '../src/types.ts';

const project = { id: 'p1', name: 'Exports', color: 'blue' } as Project;
const today = new Date(2026, 11, 1);

test('labels a release without a forecast by name, kind and date', () => {
  const r: ScheduledRelease = { key: 'p1', project, releaseDate: '2026-12-18' };
  assert.equal(describeRelease(r, today).label, 'Exports, Release Fri, Dec 18');
});

test('labels a project with a blank name "Untitled project"', () => {
  const blank = { ...project, name: '   ' };
  const r: ScheduledRelease = { key: 'p1', project: blank, releaseDate: '2026-12-18' };
  assert.equal(describeRelease(r, today).label, 'Untitled project, Release Fri, Dec 18');
  const ms: ScheduledRelease = { key: 'p1:m1', project: blank, milestone: { id: 'm1', name: 'Beta' }, releaseDate: '2026-12-18' };
  assert.equal(describeRelease(ms, today).label, 'Untitled project · Beta, Milestone ships Fri, Dec 18');
});

test('includes an at-risk forecast with its finish week in the label', () => {
  const r: ScheduledRelease = {
    key: 'p1:m1',
    project,
    milestone: { id: 'm1', name: 'Beta' },
    releaseDate: '2026-12-18',
    forecast: { status: 'at-risk', finishWeek: '2026-12-14' },
  };
  assert.equal(
    describeRelease(r, today).label,
    'Exports · Beta, Milestone ships Fri, Dec 18, At risk, forecast to finish the week of Dec 14',
  );
});

test('includes a late forecast with a finish range in the label', () => {
  const r: ScheduledRelease = {
    key: 'p1',
    project,
    releaseDate: '2026-12-18',
    forecast: { status: 'late', finishWeek: '2027-01-04', finishWeekEnd: '2027-01-11' },
  };
  assert.equal(describeRelease(r, today).label, 'Exports, Release Fri, Dec 18, Late, forecast to finish the week of Jan 4–11');
});

test('says a future late release has no finish in sight when there is no finish week', () => {
  const r: ScheduledRelease = { key: 'p1', project, releaseDate: '2026-12-18', forecast: { status: 'late', finishWeek: null } };
  assert.equal(describeRelease(r, today).label, 'Exports, Release Fri, Dec 18, Late, no finish in sight at the current pace');
  assert.equal(describeRelease(r, new Date(2026, 11, 20)).label, 'Exports, Release Fri, Dec 18, Late');
});

test('tooltip gives the full milestone name, kind and date, then the forecast on its own line', () => {
  const r: ScheduledRelease = {
    key: 'p1:m1',
    project,
    milestone: { id: 'm1', name: 'Beta' },
    releaseDate: '2026-12-18',
    forecast: { status: 'at-risk', finishWeek: '2026-12-14' },
  };
  assert.equal(
    describeRelease(r, today).tooltip,
    'Exports · Beta\nMilestone ships Fri, Dec 18\nAt risk, forecast to finish the week of Dec 14',
  );
  assert.equal(describeRelease({ key: 'p1', project, releaseDate: '2026-12-18' }, today).tooltip, 'Exports\nRelease Fri, Dec 18');
});
