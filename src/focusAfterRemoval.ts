/**
 * After a list row is removed by its Remove button, moves focus to the Remove
 * button now at the removed row's index (the next row), else the last one (the
 * previous row), else `fallback` (the list's Add button) when the list is empty.
 */
export function focusAfterRemoval(
  container: ParentNode | null,
  selector: string,
  removedIndex: number,
  fallback: HTMLElement | null,
): void {
  const buttons = container ? Array.from(container.querySelectorAll<HTMLElement>(selector)) : [];
  (buttons[Math.min(removedIndex, buttons.length - 1)] ?? fallback)?.focus();
}
