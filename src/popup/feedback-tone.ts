import { fillMatchExplanation } from '../shared/fill-match'
import { acceptMessage } from './generated-messages'

export type FeedbackTone = 'waiting' | 'done' | 'note' | 'trouble'

export const IDENTITY_FILLED = 'Identity filled.'
export const CARD_FILLED = 'Card filled.'
export const LOGIN_SAVED = 'Login saved.'
export const CARD_FRAMES_NOTE = 'Card fields are in Stripe payment frames. Approval stays bound to this page.'

const DONE = new Set([
  fillMatchExplanation('exact'),
  fillMatchExplanation('wwwAlias'),
  fillMatchExplanation('site'),
  IDENTITY_FILLED,
  CARD_FILLED,
  LOGIN_SAVED,
  acceptMessage({ state: 'confirmed' }, 'new'),
  acceptMessage({ state: 'confirmed' }, 'change'),
])

export function feedbackTone(text: string): FeedbackTone {
  if (text.endsWith('…')) return 'waiting'
  if (DONE.has(text) || text.startsWith('Code filled.')) return 'done'
  return text === CARD_FRAMES_NOTE ? 'note' : 'trouble'
}
