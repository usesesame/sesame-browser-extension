import { failureMessage } from '../../src/shared/fill-messages'
import { describe, expect, it } from 'vitest'
import { cardFillMessage, fillMessage, identityFillMessage, oneTimeCodeMessage, createMessage, changeMessage } from '../../src/content/overlay'
import { fillMatchExplanation } from '../../src/shared/fill-match'
import { oneTimeCodeSecondsMessage } from '../../src/shared/one-time-code-copy'

describe('inline fill messages', () => {
  it('explains a cancelled login fill instead of going silent', () => {
    expect(fillMessage({ code: 'cancelled' })).toBe('Fill cancelled.')
  })

  it.each(['exact', 'wwwAlias', 'site', undefined])('confirms a %s fill in one word', (matchKind) => {
    expect(fillMessage({ state: 'filled', usernameFilled: true, passwordFilled: true, matchKind })).toBe('Filled!')
  })

  it('keeps broader match types visible in the popup and ignores unknown history', () => {
    expect(fillMatchExplanation('exact')).toBe('Filled!')
    expect(fillMatchExplanation('wwwAlias')).toBe('Filled using a www match.')
    expect(fillMatchExplanation('site')).toBe('Filled using the whole site rule.')
    expect(fillMatchExplanation('parentDomain')).toBeNull()
    expect(fillMatchExplanation(undefined)).toBeNull()
  })

  it('never confirms a lookalike or a malformed result as a success', () => {
    expect(fillMessage({ state: 'filled', code: 'lookalike-domain' })).toContain('Check the address bar')
    expect(fillMessage({ matchKind: 'exact' })).not.toBe('Filled!')
  })

  it('asks for a desktop update when the host does not speak the fill protocol', () => {
    expect(fillMessage({ state: 'unavailable', code: 'protocol-mismatch' }))
      .toBe('Update Sesame to fill this login.')
  })

  it('shows the lookalike warning in the status line with the stored host', () => {
    expect(fillMessage({ state: 'unavailable', code: 'lookalike-domain', lookalike: 'apple.example' }))
      .toBe('This may be a lookalike of apple.example. Nothing was filled. Check the address bar.')
  })

  it('keeps the ordinary no-match copy and shows no lookalike warning', () => {
    const message = fillMessage({ state: 'unavailable', code: 'no-match' })
    expect(message).toBe('Check the website and Browser filling setting in Sesame.')
    expect(message).not.toMatch(/looks like/)
  })

  it('never leaves a known failure without copy', () => {
    const codes = [
      'origin-mismatch',
      'no-match',
      'vault-locked',
      'locked',
      'desktop-unavailable',
      'host-not-found',
      'host-disconnected',
      'host-exited',
      'host-communication-failed',
      'timeout',
      'approval-declined',
      'approval-unavailable',
      'approval-timeout',
      'stale-request',
      'page-changed',
      'stale-document',
      'field-write-failed',
      'no-fields',
      'signup-form',
      'password-change',
      'multiple-surfaces',
    ]
    for (const code of codes) {
      expect(fillMessage({ code }).length, code).toBeGreaterThan(0)
    }
  })

  it('distinguishes an approval timeout from a missing desktop reply for logins and codes', () => {
    expect(fillMessage({ code: 'approval-timeout' })).toBe('Try again and approve the request in Sesame.')
    expect(oneTimeCodeMessage({ ok: false, code: 'approval-timeout' })).toBe('Try again and approve the request in Sesame.')
    expect(fillMessage({ code: 'timeout' })).toBe('Open Sesame and try again when it responds.')
    expect(oneTimeCodeMessage({ ok: false, code: 'timeout' })).toBe(
      'Open Sesame and try again when it responds.',
    )
  })

  it('keeps card and identity failures non-empty', () => {
    expect(cardFillMessage({ ok: false, code: 'cancelled' })).toBe('Fill cancelled.')
    expect(cardFillMessage({ ok: false, code: 'untrusted-frame' }).length).toBeGreaterThan(0)
    expect(identityFillMessage({ ok: false, code: 'no-fields' }).length).toBeGreaterThan(0)
    expect(identityFillMessage({ ok: false, code: 'field-write-failed' }).length).toBeGreaterThan(0)
    expect(identityFillMessage({ ok: false, code: 'vault-locked' })).toBe('Unlock Sesame, then try again.')
    expect(identityFillMessage({ ok: false, code: 'no-match' })).toBe('Add an identity in Sesame.')
    expect(identityFillMessage({ ok: false, code: 'approval-declined' })).toBe('Fill declined in Sesame.')
  })

  it('explains identity connection, approval and multiple-form failures', () => {
    expect(identityFillMessage({ ok: false, code: 'host-not-found' })).toBe('Install and open Sesame.')
    expect(identityFillMessage({ ok: false, code: 'timeout' })).toBe(
      'Open Sesame and try again when it responds.',
    )
    expect(identityFillMessage({ ok: false, code: 'host-exited' })).toBe(
      'Desktop disconnected. Reopen Sesame.',
    )
    expect(identityFillMessage({ ok: false, code: 'approval-unavailable' })).toBe(
      'Open Sesame to approve the request.',
    )
    expect(identityFillMessage({ ok: false, code: 'stale-request' })).toBe(
      'Try again and approve the request in Sesame.',
    )
    expect(identityFillMessage({ ok: false, code: 'multiple-matches' })).toBe(
      'Click in the form you want to fill.',
    )
  })

  it('reports the filled one-time code and its remaining window', () => {
    expect(oneTimeCodeMessage({ ok: true, remainingSeconds: 18 }))
      .toBe('Code filled. About 18 seconds remain.')
    expect(oneTimeCodeMessage({ ok: true, remainingSeconds: 1 }))
      .toBe('Code filled. About 1 second remain.')
  })

  it('shares one seconds message with the popup in singular and plural', () => {
    expect(oneTimeCodeSecondsMessage(12)).toBe('Code filled. About 12 seconds remain.')
    expect(oneTimeCodeSecondsMessage(1)).toBe('Code filled. About 1 second remain.')
    expect(oneTimeCodeSecondsMessage(0)).toBe('')
    expect(oneTimeCodeMessage({ ok: true, remainingSeconds: 12 })).toBe(oneTimeCodeSecondsMessage(12))
  })

  it('maps the one-time code failures to the existing fill copy', () => {
    expect(oneTimeCodeMessage({ ok: false, code: 'desktop-unavailable' })).toBe('Open Sesame, then try again.')
    expect(oneTimeCodeMessage({ ok: false, code: 'vault-locked' })).toBe('Unlock Sesame, then try again.')
    expect(oneTimeCodeMessage({ ok: false, code: 'no-match' })).toBe('Check the code for this site in Sesame.')
    expect(oneTimeCodeMessage({ ok: false, code: 'approval-declined' })).toBe('Fill declined in Sesame.')
    expect(oneTimeCodeMessage({ ok: false, code: 'stale-document' })).toBe('Check the new page, then try again.')
    expect(oneTimeCodeMessage({ ok: false, code: 'field-write-failed' })).toBe('Check the fields and enter any missing details.')
    expect(oneTimeCodeMessage({ ok: false, code: 'no-fields' })).toBe('Click the code field, then try again.')
    expect(oneTimeCodeMessage({ ok: false, code: 'unexpected' })).toBe('Check the form before trying again.')
    expect(oneTimeCodeMessage(undefined)).toBe('Check the form before trying again.')
  })
})

describe('actionable fill failures', () => {
  it.each([
    ['multiple-matches', 'Click the login field, then try again.'],
    ['origin-mismatch', 'Check the page address, then try again.'],
    ['page-check-failed', 'Refresh to check this page again.'],
    ['fill-in-progress', 'Finish the open request in Sesame first.'],
    ['pairing-required', 'Open the Sesame popup and choose Open pairing settings.'],
    ['approval-unavailable', 'Open Sesame to approve the request.'],
    ['fill-interrupted', 'The fill was interrupted. Check the form, then try again.'],
    ['page-changed', 'Check the new page, then try again.'],
    ['timeout', 'Open Sesame and try again when it responds.'],
  ])('explains %s without naming an account', (code, message) => {
    expect(fillMessage({ state: 'unavailable', code, username: 'mira@harbour.example' })).toBe(message)
  })

  it.each(['constructor', '__proto__', 'toString', 'other-timeout', 'approval-declined-extra'])(
    'does not guess a reason for %s', code => {
      expect(fillMessage({ code })).toBe('Check the form before trying again.')
    },
  )
})

it('gives the same instruction directly and when a popup reply is relayed', () => {
  const surfaces = { login: fillMessage, card: cardFillMessage, identity: identityFillMessage, totp: oneTimeCodeMessage, create: createMessage, change: changeMessage }
  for (const [surface, format] of Object.entries(surfaces)) {
    for (const code of ['no-match', 'no-fields', 'page-changed', 'fill-in-progress', 'approval-timeout', 'multiple-matches', 'pairing-required']) {
      const result = { state: 'unavailable', code, surface }
      expect(format({ ok: false, code })).toBe(failureMessage(result))
      expect(fillMessage(result)).toBe(failureMessage(result))
    }
  }
})
