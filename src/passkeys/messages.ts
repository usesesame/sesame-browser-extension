import type { PasskeyAnswer, PasskeyOperation, PasskeyRequest } from '../protocol/passkey'

export const PASSKEY_PORT = 'sesame:passkey'
export const PASSKEY_REQUEST_EVENT = 'sesame:passkey-request'
export const PASSKEY_CANCEL_EVENT = 'sesame:passkey-cancel'
export const PASSKEY_ANSWER_EVENT = 'sesame:passkey-answer'

export interface PasskeyPageRequest {
  id: string
  operation: PasskeyOperation
  passkey: PasskeyRequest
}

export interface PasskeyPageAnswer {
  id: string
  answer: PasskeyAnswer | null
}

export function readEvent<T>(event: Event): T | null {
  try {
    const detail = (event as CustomEvent<unknown>).detail
    return typeof detail === 'string' ? JSON.parse(detail) as T : null
  } catch {
    return null
  }
}

export function sendEvent(name: string, message: unknown): { taken: boolean } {
  const event = new CustomEvent(name, { detail: JSON.stringify(message), cancelable: true })
  return { taken: !document.dispatchEvent(event) }
}
