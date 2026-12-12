// Text fields record their undo step on focus/blur, so typing a word is one step.
export const PROJECT_TEXT_FIELDS: ReadonlySet<string> = new Set(['name', 'url', 'notes']);
export const MILESTONE_TEXT_FIELDS: ReadonlySet<string> = new Set(['name']);

// Whether a patch changes a field outside `textFields`, which needs its own undo step
// before it is applied. Unset and null count as the same value.
export function changesDiscreteField<T extends object>(
  current: T | undefined,
  patch: Partial<T>,
  textFields: ReadonlySet<string>,
): boolean {
  if (!current) return false;
  return (Object.keys(patch) as (keyof T & string)[]).some(key => {
    if (textFields.has(key)) return false;
    return (current[key] ?? null) !== (patch[key] ?? null);
  });
}

// Whether a focused text edit changed the plan. Compares content, not references, so
// updates that also reached the snapshot (such as GitHub milestone sync) don't count.
export function textEditChanged(snapshot: unknown, current: unknown): boolean {
  return snapshot !== current && JSON.stringify(snapshot) !== JSON.stringify(current);
}
