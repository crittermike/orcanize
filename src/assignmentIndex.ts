import type { Assignment, ID } from './types';

export type AssignmentIndex = {
  byCell: Map<string, Assignment[]>;
  byPerson: Map<ID, Assignment[]>;
};

const NONE: Assignment[] = [];

const cellKey = (personId: ID, weekId: string) => `${personId}\u0000${weekId}`;

/** Groups assignments by person + week and by person in one pass, keeping array order. */
export const indexAssignments = (assignments: Assignment[]): AssignmentIndex => {
  const byCell = new Map<string, Assignment[]>();
  const byPerson = new Map<ID, Assignment[]>();
  for (const a of assignments) {
    const key = cellKey(a.personId, a.weekId);
    const cell = byCell.get(key);
    if (cell) cell.push(a);
    else byCell.set(key, [a]);
    const person = byPerson.get(a.personId);
    if (person) person.push(a);
    else byPerson.set(a.personId, [a]);
  }
  return { byCell, byPerson };
};

export const cellAssignments = (index: AssignmentIndex, personId: ID, weekId: string): Assignment[] =>
  index.byCell.get(cellKey(personId, weekId)) ?? NONE;

export const personAssignments = (index: AssignmentIndex, personId: ID): Assignment[] =>
  index.byPerson.get(personId) ?? NONE;
