import { isRecord } from '../shared/values'

export const MAX_PASSKEY_CREDENTIALS = 64
export type PasskeyOperation = 'passkey-create' | 'passkey-use'

export interface PasskeyRequest {
  rpId: string
  challenge: string
  verify: boolean
  credentials: string[]
  userHandle?: string
  username?: string
  displayName?: string
}

export interface PasskeyAnswer {
  credentialId: string
  clientData: string
  authenticatorData: string
  attestation?: string
  publicKey?: string
  signature?: string
  userHandle?: string
}

const USE_KEYS = ['rpId', 'challenge', 'verify', 'credentials']
const CREATE_KEYS = [...USE_KEYS, 'userHandle', 'username', 'displayName']
const USED_KEYS = ['credentialId', 'clientData', 'authenticatorData', 'signature', 'userHandle']
const CREATED_KEYS = ['credentialId', 'clientData', 'authenticatorData', 'attestation', 'publicKey']
const MAX_NAME_BYTES = 4096

export function isPasskeyOperation(value: unknown): value is PasskeyOperation {
  return value === 'passkey-create' || value === 'passkey-use'
}

export function isPasskeyRequest(value: unknown, operation: PasskeyOperation): value is PasskeyRequest {
  const creating = operation === 'passkey-create'
  if (!isRecord(value) || !hasKeys(value, creating ? CREATE_KEYS : USE_KEYS)) return false
  return typeof value.rpId === 'string'
    && value.rpId.length > 0
    && value.rpId.length <= 253
    && isBytes(value.challenge, 16, 1024)
    && typeof value.verify === 'boolean'
    && Array.isArray(value.credentials)
    && value.credentials.length <= MAX_PASSKEY_CREDENTIALS
    && value.credentials.every((id) => isBytes(id, 1, 1023))
    && (!creating || (isBytes(value.userHandle, 1, 64) && isName(value.username) && isName(value.displayName)))
}

export function isPasskeyAnswer(value: unknown, operation: PasskeyOperation): value is PasskeyAnswer {
  const keys = operation === 'passkey-create' ? CREATED_KEYS : USED_KEYS
  return isRecord(value) && hasKeys(value, keys) && keys.every((key) => isBytes(value[key], 1, 12_288))
}

function hasKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => key in value)
}

function isName(value: unknown): boolean {
  return typeof value === 'string' && new TextEncoder().encode(value).byteLength <= MAX_NAME_BYTES
}

function isBytes(value: unknown, minimum: number, maximum: number): boolean {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) return false
  const length = Math.floor(value.length * 3 / 4)
  return length >= minimum && length <= maximum
}
