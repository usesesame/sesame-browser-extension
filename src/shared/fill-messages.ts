import { FILLED } from './fill-match'
import { lookalikeWarningForResult } from './lookalike-warning'
import { oneTimeCodeSecondsMessage } from './one-time-code-copy'
import { isRecord } from './values'

export type ResultSurface = 'login' | 'identity' | 'card' | 'totp' | 'change' | 'create'

const CHECK_FORM = 'Check the form before trying again.'
const CHECK_VAULT = 'Check your vault before trying again.'
const CHECK_PAGE = 'Refresh to check this page again.'
const PAGE_CHANGED = 'Check the new page, then try again.'
const DISCONNECTED = 'Desktop disconnected. Reopen Sesame.'
const UNLOCK = 'Unlock Sesame, then try again.'
const UPDATE = 'Update Sesame and the extension, then try again.'
const TIMEOUT = 'Open Sesame and try again when it responds.'
const RESTART = 'Restart Sesame, then try again.'

const common = {
  'approval-declined': 'Fill declined in Sesame.',
  'approval-timeout': 'Try again and approve the request in Sesame.',
  'approval-unavailable': 'Open Sesame to approve the request.',
  'cancelled': 'Fill cancelled.',
  'content-bridge-unavailable': CHECK_PAGE,
  'desktop-unavailable': 'Open Sesame, then try again.',
  'field-covered': 'Close what covers the form, then try again.',
  'field-write-failed': 'Check the fields and enter any missing details.',
  'fill-failed': CHECK_FORM,
  'fill-in-progress': 'Finish the open request in Sesame first.',
  'fill-interrupted': 'The fill was interrupted. Check the form, then try again.',
  'fill-unavailable': UPDATE,
  'fill-version-unsupported': UPDATE,
  'host-communication-failed': DISCONNECTED,
  'host-disconnected': DISCONNECTED,
  'host-exited': DISCONNECTED,
  'host-forbidden': 'Install the extension linked from the Sesame website.',
  'host-not-found': 'Install and open Sesame.',
  'host-rejected-request': UPDATE,
  'invalid-inspection': CHECK_PAGE,
  'invalid-outcome': CHECK_FORM,
  'invalid-request': CHECK_PAGE,
  'invalid-response': RESTART,
  'invalid-selection': 'Choose a login again in Sesame.',
  'locked': UNLOCK,
  'native-runtime-error': RESTART,
  'native-timeout': TIMEOUT,
  'no-active-tab': 'Open the page in an active tab and try again.',
  'origin-mismatch': 'Check the page address, then try again.',
  'page-changed': PAGE_CHANGED,
  'page-check-failed': CHECK_PAGE,
  'page-restricted': 'Open the site in a new tab and try again.',
  'pairing-required': 'Open the Sesame popup and choose Open pairing settings.',
  'password-limit-too-short': "This site's password limit is too short.",
  'protocol-mismatch': UPDATE,
  'request-mismatch': RESTART,
  'stale-document': PAGE_CHANGED,
  'stale-request': 'Try again and approve the request in Sesame.',
  'timeout': TIMEOUT,
  'unsafe-response': RESTART,
  'vault-locked': UNLOCK,
  'write-unconfirmed': 'Sesame did not confirm the change. Check your vault before trying again.',
}

export const FILL_MESSAGES = {
  ...common,
  'multiple-matches': 'Click the login field, then try again.',
  'no-match': 'Check the website and Browser filling setting in Sesame.',
  'no-fields': 'Open the login form, then try again.',
  'protocol-mismatch': 'Update Sesame to fill this login.',
  'notice-lost': 'Check the address bar and the form before trying again.',
  'shortcut-blocked': 'Open the login in a new tab and try again.',
  'signup-or-password-change': 'Open the login form to fill a saved password.',
}

const generated = {
  ...common,
  cancelled: CHECK_VAULT,
  'field-write-failed': CHECK_VAULT,
  'fill-failed': CHECK_VAULT,
  'fill-interrupted': CHECK_VAULT,
  'multiple-matches': 'Click the password field, then try again.',
  'no-fields': 'Open the password form, then try again.',
  'no-match': FILL_MESSAGES['no-match'],
  'not-password-change-form': 'Open the form for changing your password.',
  'not-registration-form': 'Open the form for creating an account.',
  'origin-mismatch': CHECK_VAULT,
  'page-changed': CHECK_VAULT,
  'password-change-fill-failed': CHECK_VAULT,
  'password-change-form': 'Choose Change password in the Sesame popup for this form.',
  'registration-fill-failed': CHECK_VAULT,
  'stale-document': CHECK_VAULT,
  timeout: CHECK_VAULT,
}

const messages: Record<ResultSurface, Readonly<Record<string, string>>> = {
  login: FILL_MESSAGES,
  identity: {
    ...common,
    'multiple-matches': 'Click in the form you want to fill.',
    'no-match': 'Add an identity in Sesame.',
    'no-fields': 'Click a field for your details, then try again.',
    'protocol-mismatch': 'Update Sesame to fill this identity.',
  },
  card: {
    ...common,
    'card-suggestions-disabled': 'Turn on card suggestions in settings.',
    'insecure-page': 'Open the HTTPS page to fill a card.',
    'multiple-matches': 'Click the card field, then try again.',
    'untrusted-frame': 'Check the payment site before entering card details.',
    'no-match': 'Add a card in Sesame.',
    'no-fields': 'Open the card form, then try again.',
    'protocol-mismatch': 'Update Sesame to fill this card.',
  },
  totp: {
    ...common,
    'multiple-matches': 'Click the code field, then try again.',
    'no-match': 'Check the code for this site in Sesame.',
    'no-fields': 'Click the code field, then try again.',
    'protocol-mismatch': 'Update Sesame to fill this code.',
  },
  create: {
    ...generated,
    'approval-declined': 'Nothing was created.',
    'pending-version-unsupported': 'Update the Sesame desktop app to create passwords here.',
  },
  change: {
    ...generated,
    'approval-declined': 'Change declined. Nothing changed.',
    'pending-version-unsupported': 'Update the Sesame desktop app to change passwords here.',
  },
}

export function failureMessage(result: unknown, surface?: ResultSurface): string {
  const warning = lookalikeWarningForResult(result)
  if (warning) return warning
  const kind = surface ?? recordString(result, 'surface')
  const map = Object.hasOwn(messages, kind) ? messages[kind as ResultSurface] : messages.login
  const code = recordString(result, 'code') || recordString(result, 'reason')
  if (Object.hasOwn(map, code)) return map[code]
  return kind === 'create' || kind === 'change' ? CHECK_VAULT : CHECK_FORM
}

export function fillMessage(result: unknown): string {
  return loginFilled(result) ? FILLED : failureMessage(result)
}

export function cardFillMessage(result: unknown): string {
  if (isRecord(result) && result.ok === true && Array.isArray(result.filledFields) && result.filledFields.length) {
    const count = result.filledFields.length
    return count === 1 ? 'Filled one card field.' : `Filled ${count} card fields.`
  }
  return failureMessage(result, 'card')
}

export function oneTimeCodeMessage(result: unknown): string {
  const remaining = isRecord(result) && result.ok === true && typeof result.remainingSeconds === 'number'
    ? result.remainingSeconds : 0
  return oneTimeCodeSecondsMessage(remaining) || failureMessage(result, 'totp')
}

export function identityFillMessage(result: unknown): string {
  return isRecord(result) && result.ok === true ? 'Identity filled.' : failureMessage(result, 'identity')
}

export function createMessage(result: unknown): string {
  if (isRecord(result) && result.ok === true && !result.code) {
    return result.usernameFilled === true
      ? 'Sesame filled your email and password and saved the new login. Submit the form, then confirm in Sesame.'
      : 'Sesame saved a new login. Submit the form, then confirm in Sesame.'
  }
  return failureMessage(result, 'create')
}

export function changeMessage(result: unknown): string {
  return failureMessage(result, 'change')
}

function loginFilled(result: unknown): boolean {
  const surface = recordString(result, 'surface')
  return (!surface || surface === 'login') && recordString(result, 'state') === 'filled' && !recordString(result, 'code')
}

export function recordString(value: unknown, key: string): string {
  return isRecord(value) && typeof value[key] === 'string' ? value[key] : ''
}

export function failureForTitle(title: string): { code: string; surface?: ResultSurface } | undefined {
  for (const surface of Object.keys(messages) as ResultSurface[]) {
    for (const [code, message] of Object.entries(messages[surface])) {
      if (message === title) return surface === 'login' ? { code } : { code, surface }
    }
  }
  return undefined
}
