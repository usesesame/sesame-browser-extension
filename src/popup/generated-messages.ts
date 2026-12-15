export type PendingKindView = 'change' | 'new' | null

export const GENERATED_MESSAGES = {
  waiting: {
    change: 'Sesame saved the new password. Submit the form, then tell Sesame if the site accepted it.',
    new: 'Sesame saved a new login. Submit the form, then tell Sesame if the site accepted it.',
  },
} as const

const FAILURES: Readonly<Record<string, string>> = {
  'write-unconfirmed': 'Sesame did not confirm the change. Check your vault before trying again.',
  'pairing-required': 'Pair this browser in Sesame settings.',
  'approval-declined': 'Change declined. Nothing changed.',
  'approval-timeout': 'The approval expired. Try again.',
  'approval-unavailable': 'Open Sesame to approve the request.',
  'cancelled': 'Cancelled. Check your vault for the new password.',
  'desktop-unavailable': 'Open Sesame, then try again.',
  'fill-in-progress': 'Sesame is busy. Try again shortly.',
  'host-disconnected': 'Desktop disconnected. Reopen Sesame.',
  'host-not-found': 'Open Sesame, then try again.',
  'multiple-matches': 'Multiple forms found.',
  'no-fields': 'No password fields were found on this page.',
  'no-match': 'No saved login matches this site.',
  'not-password-change-form': 'This is not a password change form.',
  'not-registration-form': 'This is not a sign-up form.',
  'page-changed': 'Page changed. Check your vault.',
  'password-change-form': 'This is a password-change form. Choose Change password instead.',
  'password-limit-too-short': "This site's password limit is too short.",
  'pending-version-unsupported': 'Update the Sesame desktop app to do this from the browser.',
  'protocol-mismatch': 'Update Sesame and the extension, then try again.',
  'stale-document': 'The page reloaded. Check Sesame.',
  'stale-request': 'That request expired. Try again.',
  'timeout': 'Sesame did not answer in time. Try again.',
  'vault-locked': 'Unlock Sesame, then try again.',
}

function code(value: unknown): string {
  return typeof value === 'object' && value !== null && typeof (value as { code?: unknown }).code === 'string'
    ? (value as { code: string }).code
    : ''
}

function state(value: unknown): string {
  return typeof value === 'object' && value !== null && typeof (value as { state?: unknown }).state === 'string'
    ? (value as { state: string }).state
    : ''
}

export function generatedMessage(result: unknown): string {
  if (state(result) === 'changed') return GENERATED_MESSAGES.waiting.change
  if (state(result) === 'created') {
    return (result as { usernameFilled?: unknown }).usernameFilled === true
      ? 'Sesame filled your email and password and saved the new login. Submit the form, then tell Sesame if the site accepted it.'
      : GENERATED_MESSAGES.waiting.new
  }
  return FAILURES[code(result)] ?? 'Sesame could not finish this. Check Sesame.'
}

export function acceptMessage(result: unknown, kind: PendingKindView): string {
  const current = state(result)
  if (current === 'confirmed') return kind === 'new' ? 'Sesame kept the new login.' : 'Sesame kept the new password.'
  if (current === 'returned') return 'You already went back in Sesame.'
  if (current === 'unknown' || code(result) === 'pending-not-found') return 'This change is no longer waiting here. Check Sesame.'
  if (current === 'unconfirmed') return 'Sesame has not confirmed it yet. Check Sesame.'
  return FAILURES[code(result)] ?? 'Sesame could not record that. Check Sesame.'
}
