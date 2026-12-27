import { failureMessage } from '../shared/fill-messages'

export type PendingKindView = 'change' | 'new' | null

export const GENERATED_MESSAGES = {
  waiting: {
    change: 'Sesame saved the new password. Submit the form, then tell Sesame if the site accepted it.',
    new: 'Sesame saved a new login. Submit the form, then tell Sesame if the site accepted it.',
  },
} as const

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

export function generatedMessage(result: unknown, surface: 'change' | 'create' = 'change'): string {
  if (state(result) === 'changed') return GENERATED_MESSAGES.waiting.change
  if (state(result) === 'created') {
    return (result as { usernameFilled?: unknown }).usernameFilled === true
      ? 'Sesame filled your email and password and saved the new login. Submit the form, then tell Sesame if the site accepted it.'
      : GENERATED_MESSAGES.waiting.new
  }
  return failureMessage(result, surface)
}

export function acceptMessage(result: unknown, kind: PendingKindView): string {
  const current = state(result)
  if (current === 'confirmed') return kind === 'new' ? 'Sesame kept the new login.' : 'Sesame kept the new password.'
  if (current === 'returned') return 'You already went back in Sesame.'
  if (current === 'unknown' || code(result) === 'pending-not-found') return 'This change is no longer waiting here. Check Sesame.'
  if (current === 'unconfirmed') return 'Sesame has not confirmed it yet. Check Sesame.'
  return failureMessage(result, kind === 'new' ? 'create' : 'change')
}
