import { describe, expect, it } from 'vitest'
import { feedbackTone } from '../../src/popup/feedback-tone'
import { acceptMessage, generatedMessage } from '../../src/popup/generated-messages'
import { FILL_MESSAGES } from '../../src/shared/fill-messages'
import { SAVE_MESSAGES } from '../../src/popup/login-messages'
import { pageSurfaceView } from '../../src/popup/page-surfaces'
import { fillMatchExplanation } from '../../src/shared/fill-match'
import { oneTimeCodeSecondsMessage } from '../../src/shared/one-time-code-copy'

describe('popup feedback', () => {
  it('shows a tick only when something worked', () => {
    for (const match of ['exact', 'wwwAlias', 'site']) expect(feedbackTone(fillMatchExplanation(match)!)).toBe('done')
    expect(feedbackTone(oneTimeCodeSecondsMessage(12))).toBe('done')
    expect(feedbackTone(acceptMessage({ state: 'confirmed' }, 'new'))).toBe('done')
    for (const message of [...Object.values(FILL_MESSAGES), ...Object.values(SAVE_MESSAGES), generatedMessage(null), acceptMessage({ state: 'unconfirmed' }, 'new')]) {
      expect(feedbackTone(message), message).toBe('trouble')
    }
  })

  it('shows progress and notes without a warning', () => {
    expect(feedbackTone('Waiting for approval…')).toBe('waiting')
    const note = pageSurfaceView({ state: 'checked', card: { state: 'ready', fields: ['number'], embedded: true } }).cardFeedback
    expect(note).not.toBe('')
    expect(feedbackTone(note)).toBe('note')
  })
})
