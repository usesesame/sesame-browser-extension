const COMMON_ERRORS: Readonly<Record<string, string>> = {
  'approval-declined': 'Fill declined in Sesame.',
  'approval-timeout': 'Approval expired. Try again.',
  'approval-unavailable': 'Open Sesame to approve the request.',
  'cancelled': 'Fill cancelled.',
  'desktop-unavailable': 'Keep Sesame open, then try again.',
  'field-write-failed': 'Site blocked the fill. Nothing was submitted.',
  'fill-in-progress': 'A fill request is already open.',
  'host-disconnected': 'Desktop disconnected. Reopen Sesame.',
  'host-not-found': 'Open the Sesame desktop app, then retry.',
  'invalid-response': 'Invalid reply. Restart Sesame.',
  'origin-mismatch': 'Page changed. Try again.',
  'page-changed': 'Page changed. Nothing was filled.',
  'page-restricted': 'This page cannot be filled.',
  'stale-document': 'Page reloaded. Nothing was filled.',
  'stale-request': 'Approval expired. Try again.',
  'timeout': 'Approval timed out. Try again.',
  'vault-locked': 'Unlock Sesame.',
}

export const FILL_MESSAGES: Readonly<Record<string, string>> = {
  ...COMMON_ERRORS,
  'fill-unavailable': 'Filling is unavailable in this desktop build.',
  'invalid-selection': 'That login is no longer available. Try again.',
  'multiple-matches': 'Multiple login forms found.',
  'no-match': 'No matching login for this site.',
  'no-fields': 'No sign-in fields to fill on this page.',
  'not-password-change-form': 'This is not a password change form.',
  'password-change-fill-failed': 'Sesame could not create a new password for this form.',
  'protocol-mismatch': 'Update Sesame to fill this login.',
  'shortcut-blocked': 'The shortcut could not access this page. Open the login in a new tab and try again.',
  'signup-or-password-change': 'This is not a sign-in form.',
}

export const IDENTITY_MESSAGES: Readonly<Record<string, string>> = {
  ...COMMON_ERRORS,
  'no-match': 'Add an identity in Sesame.',
  'no-fields': 'No identity fields found.',
}

const CARD_ERRORS: Readonly<Record<string, string>> = {
  ...COMMON_ERRORS,
  'card-suggestions-disabled': 'Turn on card suggestions in settings.',
  'insecure-page': 'Cards require HTTPS.',
  'untrusted-frame': 'Sesame cannot fill this embedded form.',
  'no-match': 'Add a card in Sesame.',
  'no-fields': 'No card fields found.',
  'protocol-mismatch': 'Update Sesame to fill this card.',
}

const CODE_ERRORS: Readonly<Record<string, string>> = {
  ...COMMON_ERRORS,
  'no-match': 'No code for this site.',
  'no-fields': 'No code field found.',
  'protocol-mismatch': 'Update Sesame to fill this code.',
}

export function cardError(code: string): string {
  return CARD_ERRORS[code] ?? 'Sesame could not fill the card.'
}

export function codeError(code: string): string {
  return CODE_ERRORS[code] ?? 'Sesame could not fill the code.'
}

export const SAVE_MESSAGES: Readonly<Record<string, string>> = {
  'write-unconfirmed': 'Sesame did not confirm the change. Check your vault before trying again.',
  'pairing-required': 'Pair this browser in Sesame settings.',
  'approval-declined': 'Nothing was saved. The save was declined or this site is excluded in Browser settings.',
  'approval-timeout': 'Save approval expired. Try again.',
  'approval-unavailable': 'Open Sesame to approve the save.',
  'desktop-unavailable': 'Open Sesame and try saving again.',
  'host-disconnected': 'Desktop disconnected. Reopen Sesame.',
  'host-exited': 'Desktop disconnected. Reopen Sesame.',
  'host-forbidden': 'Install the extension linked from the Sesame website.',
  'host-not-found': 'Open Sesame and try saving again.',
  'invalid-capture': 'Sesame could not verify that form. Nothing was saved.',
  'no-password': 'Fill the form with Sesame first.',
  'protocol-mismatch': 'Update Sesame and the extension.',
  'save-failed': 'Sesame could not save this login.',
  'save-in-progress': 'A save request is already open.',
  'save-not-armed': 'Fill the form with Sesame before saving.',
  'timeout': 'Save timed out. Check your vault.',
  'vault-locked': 'Unlock Sesame and try saving again.',
}

export function noFillableLoginMessage(hostname: string): string {
  return `Check the website and Browser filling setting for ${hostname}.`
}
