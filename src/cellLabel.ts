import { FR_ID, PTO_ID, UNAVAILABLE_ID } from './capacityShared.ts';
import { milestoneLabel, projectLabel } from './milestones.ts';
import type { Milestone, Project } from './types';

/** An assignment chip's text: a sentinel's label, else the project (and milestone) name. */
export function assignmentLabel(project: Pick<Project, 'id' | 'name'>, milestone?: Pick<Milestone, 'name'>): string {
  if (project.id === PTO_ID) return 'PTO';
  if (project.id === FR_ID) return 'First responder duty';
  if (project.id === UNAVAILABLE_ID) return 'Not available';
  return projectLabel(project) + (milestone ? ` · ${milestoneLabel(milestone)}` : '');
}

/** A chart cell's accessible name: what it holds, then what activating it does. */
export function cellLabel(where: string, labels: string[], unavailable: boolean): string {
  if (unavailable) return `Not on the team: ${where}`;
  if (labels.length === 0) return `Add a project for ${where}`;
  return `${where}: ${labels.join(', ')}. Add a project`;
}
