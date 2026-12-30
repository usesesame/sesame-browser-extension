import {
  NATIVE_HOST,
  NATIVE_PROBE_TIMEOUT_MS,
  NATIVE_FILL_TIMEOUT_MS,
  NATIVE_PENDING_PASSWORD_TIMEOUT_MS,
  CAPABILITIES_PROTOCOL_VERSION,
  FILL_LOOKALIKE_PROTOCOL_VERSION,
  FILL_SITE_PROTOCOL_VERSION,
  LOCKED_AND_SIGNUP_PROTOCOL_VERSION,
  PENDING_PASSWORD_PROTOCOL_VERSION,
  makeIdentityRequest,
  makeCardRequest,
  makeChangeRequest,
  makeCreateRequest,
  makePasskeyRequest,
  makePendingRequest,
  makeRequest,
  makeSaveRequest,
  makeTotpRequest,
  safeNativeResponse,
  type DesktopCapabilities,
  type FillFields,
  type FillMatchKind,
  type IdentityFieldKey,
  type IdentityFields,
  type CardFieldKey,
  type CardFields,
  type ChangedPasswords,
  type CreatedPassword,
  type NativeRequest,
  type PasswordStyle,
  type PendingAction,
  type PendingState,
} from '../protocol/native'
import type { PasskeyAnswer, PasskeyOperation, PasskeyRequest } from '../protocol/passkey'
import type { Browser, NativePort } from '../platform/chrome'

export const NATIVE_PROBE_BUDGET_MS = 7_500
const DESKTOP_LAUNCH_WAIT_MS = 20_000
const DESKTOP_UNLOCK_WAIT_MS = 60_000
const DESKTOP_LAUNCH_POLL_MS = 1_000

type LaunchOptions = {
  timeoutMs?: number
  signal?: AbortSignal
  sleep?: (milliseconds: number) => Promise<void>
  onlyWhenRunning?: boolean
}

const TRANSIENT_PROBE_ERRORS = new Set([
  'host-disconnected',
  'host-exited',
  'host-communication-failed',
  'native-runtime-error',
  'timeout',
])

export interface NativeProbeResult {
  ok: true
  protocolVersion: number
  capabilities: DesktopCapabilities
  latencyMs: number
  attempts: number
}

export interface NativeProbeFailure {
  ok: false
  code: string
  latencyMs: number
  attempts: number
}

export async function probeNativeHost(
  browser: Browser,
  options: {
    timeoutMs?: number
    signal?: AbortSignal
    attempts?: number
    retryDelayMs?: number
    budgetMs?: number
    sleep?: (milliseconds: number) => Promise<void>
  } = {}
): Promise<NativeProbeResult | NativeProbeFailure> {
  const timeoutMs = options.timeoutMs ?? NATIVE_PROBE_TIMEOUT_MS
  const startedAt = performance.now()
  const deadline = startedAt + (options.budgetMs ?? NATIVE_PROBE_BUDGET_MS)
  const retryDelayMs = options.retryDelayMs ?? 250
  const totalAttempts = Math.max(1, options.attempts ?? 2)
  const sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)))
  let result: ConnectOnceResult | ConnectOnceFailure = { ok: false, code: 'native-runtime-error' }
  let attempts = 0

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    attempts = attempt
    const remainingMs = Math.floor(deadline - performance.now())
    result = await probeCapabilitiesOnce(browser, {
      timeoutMs: Math.max(1, Math.min(timeoutMs, remainingMs)),
      signal: options.signal,
    })
    if (result.ok
      || !TRANSIENT_PROBE_ERRORS.has(result.code)
      || attempt === totalAttempts
      || options.signal?.aborted
      || deadline - performance.now() - retryDelayMs <= 0) {
      break
    }
    await sleep(retryDelayMs)
  }

  const latencyMs = Math.round(performance.now() - startedAt)
  if (!result.ok) {
    return { ok: false, code: result.code, latencyMs, attempts }
  }
  if (!result.response.capabilities) {
    return { ok: false, code: 'invalid-response', latencyMs, attempts }
  }
  return {
    ok: true,
    protocolVersion: result.response.protocolVersion ?? LOCKED_AND_SIGNUP_PROTOCOL_VERSION,
    capabilities: result.response.capabilities,
    latencyMs,
    attempts,
  }
}

async function probeCapabilitiesOnce(
  browser: Browser,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<ConnectOnceResult | ConnectOnceFailure> {
  const deadline = performance.now() + options.timeoutMs
  const result = await connectOnce(browser, makeRequest('capabilities', LOCKED_AND_SIGNUP_PROTOCOL_VERSION), options)
  if (!result.ok && result.code === 'capabilities-version-unsupported' && !options.signal?.aborted) {
    const remainingMs = Math.floor(deadline - performance.now())
    if (remainingMs <= 0) return { ok: false, code: 'native-timeout' }
    return connectOnce(browser, makeRequest('capabilities', CAPABILITIES_PROTOCOL_VERSION), {
      timeoutMs: remainingMs,
      signal: options.signal,
    })
  }
  return result
}

export interface NativeFillResult {
  ok: true
  credential: { username: string; password: string }
  matchKind: FillMatchKind
}

export interface NativeFillFailure {
  ok: false
  code: string
  lookalike?: string
}

export type NativeActivationResult =
  | { ok: true; opened: true }
  | { ok: false; code: string }

export async function openDesktop(
  browser: Browser,
  options: { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<NativeActivationResult> {
  const result = await connectOnce(
    browser,
    makeRequest('activate'),
    { timeoutMs: options.timeoutMs ?? NATIVE_PROBE_TIMEOUT_MS, signal: options.signal }
  )
  if (!result.ok) return result
  return result.response.opened === true
    ? { ok: true, opened: true }
    : { ok: false, code: 'invalid-response' }
}

function abortableSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, milliseconds)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function waitForDesktopAfterLaunch(
  browser: Browser,
  options: LaunchOptions,
  locked: boolean,
): Promise<ConnectOnceFailure | undefined> {
  const sleep = options.sleep
    ? (milliseconds: number) => options.sleep!(milliseconds)
    : (milliseconds: number) => abortableSleep(milliseconds, options.signal)
  let deadline = performance.now() + (locked ? DESKTOP_UNLOCK_WAIT_MS : DESKTOP_LAUNCH_WAIT_MS)
  while (performance.now() < deadline) {
    if (options.signal?.aborted) return { ok: false, code: 'cancelled' }
    const remainingBeforeSleep = Math.floor(deadline - performance.now())
    if (remainingBeforeSleep <= 0) break
    await sleep(Math.min(DESKTOP_LAUNCH_POLL_MS, remainingBeforeSleep))
    if (options.signal?.aborted) return { ok: false, code: 'cancelled' }
    const remainingMs = Math.floor(deadline - performance.now())
    if (remainingMs <= 0) break
    const probe = await probeCapabilitiesOnce(browser, {
      timeoutMs: Math.min(NATIVE_PROBE_TIMEOUT_MS, remainingMs),
      signal: options.signal,
    })
    if (options.signal?.aborted) return { ok: false, code: 'cancelled' }
    if (performance.now() >= deadline) break
    if (!probe.ok) {
      if (TRANSIENT_PROBE_ERRORS.has(probe.code)) continue
      return probe
    }
    const status = probe.response.capabilities
    if (!status?.desktopAvailable) {
      if (locked) return { ok: false, code: 'desktop-unavailable' }
      continue
    }
    if (!status.locked) return
    if (!locked) {
      locked = true
      deadline = performance.now() + DESKTOP_UNLOCK_WAIT_MS
    }
  }
  return { ok: false, code: locked ? 'vault-locked' : 'desktop-unavailable' }
}

async function connectLaunchingDesktop(
  browser: Browser,
  send: (connection: { timeoutMs: number; signal?: AbortSignal }) => Promise<ConnectOnceResult | ConnectOnceFailure>,
  options: LaunchOptions = {},
  defaultTimeoutMs = NATIVE_FILL_TIMEOUT_MS,
): Promise<ConnectOnceResult | ConnectOnceFailure> {
  const connection = { timeoutMs: options.timeoutMs ?? defaultTimeoutMs, signal: options.signal }
  const first = await send(connection)
  if (first.ok || options.signal?.aborted) return first
  const waitingForUnlock = first.retryAfterUnlock === true
  if (!waitingForUnlock && (first.code !== 'desktop-unavailable' || options.onlyWhenRunning)) return first
  const activated = await openDesktop(browser, { signal: options.signal })
  if (options.signal?.aborted) return { ok: false, code: 'cancelled' }
  if (!activated.ok && !(waitingForUnlock && activated.code === 'desktop-launch-failed')) return first
  const failure = await waitForDesktopAfterLaunch(browser, options, waitingForUnlock)
  if (failure) return failure
  return send(connection)
}

export async function requestFill(
  browser: Browser,
  origin: string,
  options: LaunchOptions & { fields?: FillFields } = {}
): Promise<NativeFillResult | NativeFillFailure> {
  const fields = options.fields ?? 'both'
  const result = await connectLaunchingDesktop(browser, async (connection) => {
    const attempt = await connectOnce(browser, makeRequest('fill', origin, fields, FILL_SITE_PROTOCOL_VERSION), connection)
    if (!attempt.ok && attempt.code === 'fill-version-unsupported' && !connection.signal?.aborted) {
      return connectOnce(browser, makeRequest('fill', origin, fields, FILL_LOOKALIKE_PROTOCOL_VERSION), connection)
    }
    return attempt
  }, options)
  if (!result.ok) {
    return result
  }
  if (!result.response.credential || !result.response.matchKind) {
    return { ok: false, code: 'invalid-response' }
  }
  return { ok: true, credential: result.response.credential, matchKind: result.response.matchKind }
}

export interface NativeIdentityResult {
  ok: true
  identity: IdentityFields
}

export interface NativeIdentityFailure {
  ok: false
  code: string
}

export async function requestIdentityFill(
  browser: Browser,
  origin: string,
  fields: readonly IdentityFieldKey[],
  options: LaunchOptions = {}
): Promise<NativeIdentityResult | NativeIdentityFailure> {
  const result = await connectLaunchingDesktop(
    browser,
    (connection) => connectOnce(browser, makeIdentityRequest(origin, fields), connection),
    options,
  )
  if (!result.ok) {
    return { ok: false, code: result.code }
  }
  if (!result.response.identity) {
    return { ok: false, code: 'invalid-response' }
  }
  return { ok: true, identity: result.response.identity }
}

export async function requestCardFill(
  browser: Browser,
  origin: string,
  fields: readonly CardFieldKey[],
  options: LaunchOptions = {}
): Promise<{ ok: true; card: CardFields } | { ok: false; code: string }> {
  const result = await connectLaunchingDesktop(
    browser,
    (connection) => connectOnce(browser, makeCardRequest(origin, fields), connection),
    options,
  )
  if (!result.ok) return { ok: false, code: result.code }
  return result.response.card ? { ok: true, card: result.response.card } : { ok: false, code: 'invalid-response' }
}

export interface NativeTotpResult {
  ok: true
  totpCode: string
  remainingSeconds: number
}

export interface NativeTotpFailure {
  ok: false
  code: string
}

export async function requestTotpCode(
  browser: Browser,
  origin: string,
  options: LaunchOptions = {}
): Promise<NativeTotpResult | NativeTotpFailure> {
  const result = await connectLaunchingDesktop(
    browser,
    (connection) => connectOnce(browser, makeTotpRequest(origin), connection),
    options,
  )
  if (!result.ok) return { ok: false, code: result.code }
  return result.response.totpCode !== undefined && result.response.remainingSeconds !== undefined
    ? { ok: true, totpCode: result.response.totpCode, remainingSeconds: result.response.remainingSeconds }
    : { ok: false, code: 'invalid-response' }
}

export interface NativeSaveResult {
  ok: true
}

export interface NativeSaveFailure {
  ok: false
  code: string
}

export async function requestSave(
  browser: Browser,
  origin: string,
  payload: { password: string; kind: 'new' | 'update'; title?: string; username?: string },
  options: LaunchOptions = {}
): Promise<NativeSaveResult | NativeSaveFailure> {
  const result = await connectLaunchingDesktop(
    browser,
    (connection) => connectOnce(
      browser,
      makeSaveRequest(origin, payload.password, payload.kind, { title: payload.title, username: payload.username }),
      connection,
    ),
    options,
  )
  if (!result.ok) {
    return { ok: false, code: result.code }
  }
  return result.response.saved === true ? { ok: true } : { ok: false, code: 'invalid-response' }
}

export async function requestChange(
  browser: Browser,
  origin: string,
  style: PasswordStyle,
  options: LaunchOptions = {}
): Promise<{ ok: true; changed: ChangedPasswords } | { ok: false; code: string; lookalike?: string }> {
  const result = await connectLaunchingDesktop(
    browser,
    (connection) => connectPendingPassword(browser, () => makeChangeRequest(origin, style), connection),
    options,
    NATIVE_PENDING_PASSWORD_TIMEOUT_MS,
  )
  if (!result.ok) return result
  return result.response.changed ? { ok: true, changed: result.response.changed } : { ok: false, code: 'invalid-response' }
}

export async function requestCreate(
  browser: Browser,
  origin: string,
  style: PasswordStyle,
  options: LaunchOptions = {}
): Promise<{ ok: true; created: CreatedPassword } | { ok: false; code: string }> {
  const result = await connectLaunchingDesktop(
    browser,
    async (connection) => {
      const attempt = await connectOnce(
        browser,
        makeCreateRequest(origin, style, LOCKED_AND_SIGNUP_PROTOCOL_VERSION),
        connection,
      )
      if (!attempt.ok && attempt.code === 'create-version-unsupported' && !connection.signal?.aborted) {
        return connectPendingPassword(
          browser,
          () => makeCreateRequest(origin, style, PENDING_PASSWORD_PROTOCOL_VERSION),
          connection,
        )
      }
      return !attempt.ok && UNANSWERED_PENDING_PASSWORD_CODES.has(attempt.code)
        ? { ok: false, code: 'pending-version-unsupported' }
        : attempt
    },
    options,
    NATIVE_PENDING_PASSWORD_TIMEOUT_MS,
  )
  if (!result.ok) return { ok: false, code: result.code }
  return result.response.created ? { ok: true, created: result.response.created } : { ok: false, code: 'invalid-response' }
}

const UNANSWERED_PENDING_PASSWORD_CODES = new Set(['host-disconnected', 'host-exited'])

async function connectPendingPassword(
  browser: Browser,
  build: () => Extract<NativeRequest, { type: 'change' | 'create' }>,
  connection: { timeoutMs: number; signal?: AbortSignal },
): Promise<ConnectOnceResult | ConnectOnceFailure> {
  const result = await connectOnce(browser, build(), connection)
  return !result.ok && UNANSWERED_PENDING_PASSWORD_CODES.has(result.code)
    ? { ok: false, code: 'pending-version-unsupported' }
    : result
}

export async function requestPending(
  browser: Browser,
  origin: string,
  handle: string,
  action: PendingAction,
  options: LaunchOptions & { username?: string } = {}
): Promise<{ ok: true; state: PendingState } | { ok: false; code: string }> {
  const send = (connection: { timeoutMs: number; signal?: AbortSignal }) =>
    connectOnce(browser, makePendingRequest(origin, handle, action, options.username), connection)
  const result = action === 'accepted'
    ? await connectLaunchingDesktop(browser, send, options, NATIVE_FILL_TIMEOUT_MS)
    : await send({ timeoutMs: options.timeoutMs ?? NATIVE_PROBE_TIMEOUT_MS, signal: options.signal })
  if (!result.ok) return { ok: false, code: result.code }
  return result.response.pendingState ? { ok: true, state: result.response.pendingState } : { ok: false, code: 'invalid-response' }
}

export async function requestPasskey(
  browser: Browser,
  origin: string,
  operation: PasskeyOperation,
  passkey: PasskeyRequest,
  options: LaunchOptions = {},
): Promise<{ ok: true; passkey: PasskeyAnswer } | { ok: false; code: string }> {
  const result = await connectLaunchingDesktop(
    browser,
    (connection) => connectOnce(browser, makePasskeyRequest(origin, operation, passkey), connection),
    { ...options, onlyWhenRunning: true },
  )
  if (!result.ok) return { ok: false, code: result.code }
  return result.response.passkey ? { ok: true, passkey: result.response.passkey } : { ok: false, code: 'invalid-response' }
}

interface ConnectOnceResult {
  ok: true
  response: {
    protocolVersion?: number
    capabilities?: DesktopCapabilities
    opened?: true
    credential?: { username: string; password: string }
    matchKind?: FillMatchKind
    totpCode?: string
    remainingSeconds?: number
    identity?: IdentityFields
    card?: CardFields
    saved?: true
    changed?: ChangedPasswords
    created?: CreatedPassword
    pendingState?: PendingState
    passkey?: PasskeyAnswer
  }
}

interface ConnectOnceFailure {
  retryAfterUnlock?: true
  ok: false
  code: string
  lookalike?: string
}

export function connectOnce(
  browser: Browser,
  request: NativeRequest,
  options: { timeoutMs: number; signal?: AbortSignal }
): Promise<ConnectOnceResult | ConnectOnceFailure> {
  return new Promise((resolve) => {
    let timeout: ReturnType<typeof setTimeout> | undefined
    let finished = false
    let port: NativePort | undefined

    function finish(code: string, response?: ConnectOnceResult['response'], lookalike?: string) {
      if (finished) return
      finished = true
      if (timeout !== undefined) clearTimeout(timeout)
      try {
        options.signal?.removeEventListener('abort', onAbort)
      } catch { /* noop */ }
      try {
        port?.disconnect()
      } catch { /* noop */ }
      if (response) {
        resolve({ ok: true, response })
      } else if (port?.failure === 'vault-locked' && code === 'vault-locked') {
        resolve({ ok: false, code, retryAfterUnlock: true })
      } else if (lookalike !== undefined) {
        resolve({ ok: false, code, lookalike })
      } else {
        resolve({ ok: false, code })
      }
    }

    function onAbort() {
      finish('cancelled')
    }

    if (options.signal?.aborted) {
      finish('cancelled')
      return
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })

    try {
      port = browser.runtime.connectNative(NATIVE_HOST)
    } catch (error) {
      // Keep only the classified code; the raw message can carry local host details.
      return finish(classifyRuntimeError(browser.runtime.lastError ?? error))
    }

    if (browser.runtime.lastError) {
      return finish(classifyRuntimeError(browser.runtime.lastError))
    }

    if (!port?.onMessage || !port.onDisconnect || typeof port.postMessage !== 'function') {
      return finish('native-runtime-error')
    }

    port.onDisconnect.addListener(() => {
      if (!finished) {
        finish(port?.failure ?? (browser.runtime.lastError ? classifyRuntimeError(browser.runtime.lastError) : 'host-disconnected'))
      }
    })

    port.onMessage.addListener((raw) => {
      const response = safeNativeResponse(raw, request)
      if (!response.ok) {
        return 'lookalike' in response ? finish(response.code, undefined, response.lookalike) : finish(response.code)
      }
      if (response.ok && 'credential' in response) {
        return finish('ok', { credential: response.credential, matchKind: response.matchKind })
      }
      if (response.ok && 'totpCode' in response) {
        return finish('ok', { totpCode: response.totpCode, remainingSeconds: response.remainingSeconds })
      }
      if (response.ok && 'capabilities' in response) {
        return finish('ok', {
          protocolVersion: response.protocolVersion,
          capabilities: response.capabilities,
        })
      }
      if (response.ok && 'opened' in response) {
        return finish('ok', { opened: true })
      }
      if (response.ok && 'identity' in response) {
        return finish('ok', { identity: response.identity })
      }
      if (response.ok && 'card' in response) {
        return finish('ok', { card: response.card })
      }
      if (response.ok && 'saved' in response) {
        return finish('ok', { saved: true })
      }
      if (response.ok && 'changed' in response) {
        return finish('ok', { changed: response.changed })
      }
      if (response.ok && 'created' in response) {
        return finish('ok', { created: response.created })
      }
      if (response.ok && 'pendingState' in response) {
        return finish('ok', { pendingState: response.pendingState })
      }
      if (response.ok && 'passkey' in response) {
        return finish('ok', { passkey: response.passkey })
      }
      finish('invalid-response')
    })

    timeout = setTimeout(() => finish(port?.failure ?? 'timeout'), options.timeoutMs)

    try {
      port.postMessage(request)
    } catch {
      finish('host-communication-failed')
    }
  })
}

function classifyRuntimeError(error: unknown): string {
  const message = typeof error === 'object' && error !== null && 'message' in error
    && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message
    : ''
  const text = message.toLowerCase()
  if (text.includes('not found') || text.includes('does not exist')) return 'host-not-found'
  if (text.includes('forbidden') || text.includes('invalid name')) return 'host-forbidden'
  if (text.includes('exited') || text.includes('terminated')) return 'host-exited'
  if (text.includes('disconnect')) return 'host-disconnected'
  if (text.includes('communication') || text.includes('broken pipe')) return 'host-communication-failed'
  return 'native-runtime-error'
}
