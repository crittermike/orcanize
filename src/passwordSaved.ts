export type PasswordDialogMode = 'set' | 'change' | 'remove';

/** The toolbar confirmation shown after the password dialog saves. */
export function passwordSavedMessage(mode: PasswordDialogMode): string {
  if (mode === 'set') return 'Password set';
  if (mode === 'change') return 'Password changed';
  return 'Password removed';
}
