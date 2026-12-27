import { describe, expect, it } from 'vitest'
import { failureMessage } from '../../src/shared/fill-messages'
import { SAVE_MESSAGES } from '../../src/popup/login-messages'

describe('popup login messages', () => {
  it('does not claim that no login is saved when the desktop finds none it can fill', () => {
    const message = failureMessage({ code: 'no-match' })
    expect(message).toBe("Check the website and Browser filling setting in Sesame.")
    expect(message).not.toMatch(/no login is saved/i)
  })

  it('gives card and code actions their own recovery messages', () => {
    expect(failureMessage({ code: 'no-match' }, 'card')).toBe('Add a card in Sesame.')
    expect(failureMessage({ code: 'no-fields' }, 'card')).toBe('Open the card form, then try again.')
    expect(failureMessage({ code: 'no-match' }, 'totp')).toBe('Check the code for this site in Sesame.')
    expect(failureMessage({ code: 'no-fields' }, 'totp')).toBe('Click the code field, then try again.')
    expect(failureMessage({ code: 'approval-timeout' }, 'totp')).toBe('Try again and approve the request in Sesame.')
    expect(failureMessage({ code: 'unexpected' }, 'card')).toBe('Check the form before trying again.')
  })

  it('names both reasons the desktop declines a save', () => {
    const message = SAVE_MESSAGES['approval-declined']
    expect(message).toMatch(/^Nothing was saved\./)
    expect(message).toContain('save was declined')
    expect(message).toContain('site is excluded in Browser settings')
  })
})
