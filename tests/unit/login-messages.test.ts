import { describe, expect, it } from 'vitest'
import { cardError, codeError, SAVE_MESSAGES, noFillableLoginMessage } from '../../src/popup/login-messages'

describe('popup login messages', () => {
  it('does not claim that no login is saved when the desktop finds none it can fill', () => {
    const message = noFillableLoginMessage('never.adatum.example')
    expect(message).toBe("Check the website and Browser filling setting for never.adatum.example.")
    expect(message).not.toMatch(/no login is saved/i)
  })

  it('gives card and code actions their own recovery messages', () => {
    expect(cardError('no-match')).toBe('Add a card in Sesame.')
    expect(cardError('no-fields')).toBe('No card fields found.')
    expect(codeError('no-match')).toBe('No code for this site.')
    expect(codeError('no-fields')).toBe('No code field found.')
    expect(codeError('approval-timeout')).toBe('Approval expired. Try again.')
    expect(cardError('unexpected')).toBe('Sesame could not fill the card.')
  })

  it('names both reasons the desktop declines a save', () => {
    const message = SAVE_MESSAGES['approval-declined']
    expect(message).toMatch(/^Nothing was saved\./)
    expect(message).toContain('save was declined')
    expect(message).toContain('site is excluded in Browser settings')
  })
})
