import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CARD_PROTOCOL_VERSION,
  CAPABILITIES_PROTOCOL_VERSION,
  FILL_LOOKALIKE_PROTOCOL_VERSION,
  FILL_MATCH_PROTOCOL_VERSION,
  FILL_SITE_PROTOCOL_VERSION,
  LOCKED_AND_SIGNUP_PROTOCOL_VERSION,
  PASSKEY_PROTOCOL_VERSION,
  PENDING_PASSWORD_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  TOTP_PROTOCOL_VERSION,
  isNativeRequest,
  safeNativeResponse,
  type NativeRequest,
} from '../../src/protocol/native'

interface RequestCase {
  name: string
  valid: boolean
  message: unknown
}

interface ResponseCase {
  name: string
  hostValid: boolean
  request: NativeRequest
  message: unknown
  extensionResult?: unknown
}

interface Vectors {
  vectorSchemaVersion: number
  protocolVersion: number
  requestCases: RequestCase[]
  responseCases: ResponseCase[]
}

function renameOneTimeCodeSuccess(extensionResult: unknown): unknown {
  if (typeof extensionResult !== 'object' || extensionResult === null || Array.isArray(extensionResult)) {
    return extensionResult
  }
  const value = extensionResult as Record<string, unknown>
  if (value.ok !== true || typeof value.code !== 'string') return extensionResult
  const { code, ...rest } = value
  return { ...rest, totpCode: code }
}

const root = resolve(import.meta.dirname, '..', '..')

const CONTRACTS = [
  { directory: 'v1', protocolVersion: PROTOCOL_VERSION },
  { directory: 'v2', protocolVersion: CARD_PROTOCOL_VERSION },
  { directory: 'v3', protocolVersion: FILL_MATCH_PROTOCOL_VERSION },
  { directory: 'v4', protocolVersion: TOTP_PROTOCOL_VERSION },
  { directory: 'v5', protocolVersion: FILL_LOOKALIKE_PROTOCOL_VERSION },
  { directory: 'v6', protocolVersion: CAPABILITIES_PROTOCOL_VERSION },
  { directory: 'v7', protocolVersion: FILL_SITE_PROTOCOL_VERSION },
  { directory: 'v8', protocolVersion: PENDING_PASSWORD_PROTOCOL_VERSION },
  { directory: 'v9', protocolVersion: LOCKED_AND_SIGNUP_PROTOCOL_VERSION },
  { directory: 'v11', protocolVersion: PASSKEY_PROTOCOL_VERSION },
]

describe.each(CONTRACTS)('browser protocol vectors ($directory)', ({ directory, protocolVersion }) => {
  const downloaded = join(root, '.host-compat', directory, 'vectors.json')
  const vendored = join(root, 'contracts', 'browser', directory, 'vectors.json')
  const source = existsSync(downloaded) ? downloaded : vendored
  const vectors: Vectors = JSON.parse(readFileSync(source, 'utf8'))

  it('replays a protocol version this extension speaks', () => {
    expect(vectors.protocolVersion).toBe(protocolVersion)
  })

  it('carries cases in both directions', () => {
    expect(vectors.requestCases.length).toBeGreaterThan(0)
    expect(vectors.responseCases.length).toBeGreaterThan(0)
  })

  describe.each(vectors.requestCases)('request: $name', (testCase) => {
    it(`is ${testCase.valid ? 'accepted' : 'rejected'} by isNativeRequest`, () => {
      const message = testCase.message as { type?: string; version?: number }
      const retired = (message.type === 'capabilities'
        && message.version !== CAPABILITIES_PROTOCOL_VERSION
        && message.version !== LOCKED_AND_SIGNUP_PROTOCOL_VERSION)
        || (message.type === 'fill'
          && message.version !== FILL_LOOKALIKE_PROTOCOL_VERSION
          && message.version !== FILL_SITE_PROTOCOL_VERSION)
      expect(isNativeRequest(testCase.message)).toBe(testCase.valid && !retired)
    })
  })

  describe.each(vectors.responseCases)('response: $name', (testCase) => {
    it('produces the result the desktop contract records', () => {
      const result = safeNativeResponse(testCase.message, testCase.request)
      // The v1 vectors record the exact extension result; the v2 card vectors
      // record only whether the host accepts the response.
      if (testCase.extensionResult !== undefined) {
        const expected = testCase.extensionResult as Record<string, unknown>
        if (directory === 'v1' && testCase.request.type === 'capabilities' && expected.ok === true) {
          const capabilities = expected.capabilities as { desktopAvailable: boolean }
          expect(result).toEqual({ ok: true, protocolVersion: 1, capabilities: { desktopAvailable: capabilities.desktopAvailable } })
          return
        }
        expect(result).toEqual(directory === 'v4'
          ? renameOneTimeCodeSuccess(testCase.extensionResult)
          : testCase.extensionResult)
        return
      }
      expect(result).toMatchObject({ ok: testCase.hostValid })
    })
  })
})
