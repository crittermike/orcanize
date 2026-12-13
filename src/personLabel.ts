/** A person's display name; a blank or whitespace-only name would leave an empty label. */
export function personLabel(person: { name?: string }): string {
  return person.name?.trim() || 'Unnamed person';
}
