// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Browser, NativePort } from '../../src/platform/chrome'
import { createCoordinator } from '../../src/background/coordinator'
import {
  probeNativeHost,
  requestCreate,
  requestFill,
  requestPending,
  requestTotpCode,
} from '../../src/background/native-connection'
import { desktopStateFromResponse } from '../../src/onboarding/readiness'
import { presentConnection } from '../../src/protocol/connection-presentation'
import { attachInlineButton, cardFillMessage, createMessage, overlayHost, showFillStatus } from '../../src/content/overlay'
import { makeCreateRequest, safeNativeResponse } from '../../src/protocol/native'
import { generatedMessage } from '../../src/popup/generated-messages'
import { stubVisibilityObserver, trustedClick, visibilityObserver } from './release-visibility-stub'
import { captureShadow, giveInputsLayout } from './overlay-fixtures'

interface PortScript {
  failure?: 'vault-locked' | 'desktop-unavailable' | 'pairing-required'
  reply?: (request: Record<string, unknown>) => unknown
}

function fakeBrowser(scripts: PortScript[]): { browser: Browser; requests: Record<string, unknown>[] } {
  const requests: Record<string, unknown>[] = []
  let index = 0
  const browser: Browser = {
    runtime: {
      getManifest: () => ({ version: '0.3.1' }),
      getURL: (path) => path,
      connectNative: () => {
        const script = scripts[Math.min(index, scripts.length - 1)] ?? {}
        index += 1
        browser.runtime.lastError = undefined
        const listeners: Array<(message: unknown) => void> = []
        let disconnected = () => {}
        const port: NativePort = {
          failure: script.failure,
          name: 'app.usesesame.browser',
          postMessage(message) {
            const req = message as Record<string, unknown>
            requests.push(req)
            if (script.failure) queueMicrotask(disconnected)
            else if (script.reply) {
              queueMicrotask(() => {
                listeners.forEach((listener) => listener(script.reply!(req)))
              })
            }
          },
          disconnect: () => {},
          onMessage: { addListener: (cb) => { listeners.push(cb) }, removeListener: () => {} },
          onDisconnect: { addListener: (callback) => { disconnected = callback }, removeListener: () => {} },
        }
        return port
      },
    },
    tabs: { query: async () => [] },
    scripting: { executeScript: async () => [] },
  }
  return { browser, requests }
}

const origin = 'https://signup.example.test'
const handle = 'fictional-handle-for-examples-only-AAAAAAAA'

describe('protocol v9 locked detection and fallback', () => {
  it('surfaces desktop-locked upfront when v9 capabilities reports locked true', async () => {
    const { browser } = fakeBrowser([
      {
        reply: (req) => ({
          version: 9,
          type: 'capabilities',
          requestId: req.requestId,
          installed: true,
          desktopAvailable: true,
          locked: true,
        }),
      },
    ])
    const coordinator = createCoordinator(browser)
    const connection = await coordinator.checkConnection()

    expect(connection.state).toBe('desktop-locked')
    expect(connection.capabilities).toEqual({ desktopAvailable: true, locked: true })
    expect(coordinator.state().phase).toEqual({ name: 'desktop-locked' })
    expect(desktopStateFromResponse(connection)).toEqual({ status: 'blocked', code: 'vault-locked' })
    expect(presentConnection('vault-locked').title).toBe('Sesame is locked')
  })

  it('falls back from v9 to v6 capabilities on an older desktop', async () => {
    const { browser, requests } = fakeBrowser([
      {
        reply: (req) => ({
          version: req.version,
          type: 'error',
          requestId: req.requestId,
          message: 'Unsupported protocol version.',
        }),
      },
      {
        reply: (req) => ({
          version: 6,
          type: 'capabilities',
          requestId: req.requestId,
          installed: true,
          desktopAvailable: true,
        }),
      },
    ])

    const probe = await probeNativeHost(browser, { timeoutMs: 200 })
    expect(probe).toMatchObject({
      ok: true,
      protocolVersion: 6,
      capabilities: { desktopAvailable: true },
    })
    expect(requests.map((req) => `${req.type}:${req.version}`)).toEqual(['capabilities:9', 'capabilities:6'])
  })

  it('bounds v6 capabilities fallback to the remaining probe timeout budget', async () => {
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const requests: Record<string, unknown>[] = []
    const browser: Browser = {
      runtime: {
        getManifest: () => ({ version: '0.3.1' }),
        getURL: (path) => path,
        connectNative: () => {
          const listeners: Array<(message: unknown) => void> = []
          return {
            name: 'app.usesesame.browser',
            postMessage(message) {
              const req = message as Record<string, unknown>
              requests.push(req)
              now += 150
              queueMicrotask(() => {
                listeners.forEach((listener) => listener({
                  version: 9,
                  type: 'error',
                  requestId: req.requestId,
                  message: 'Unsupported protocol version.',
                }))
              })
            },
            disconnect: () => {},
            onMessage: { addListener: (cb) => { listeners.push(cb) }, removeListener: () => {} },
            onDisconnect: { addListener: () => {}, removeListener: () => {} },
          }
        },
      },
      tabs: { query: async () => [] },
      scripting: { executeScript: async () => [] },
    }

    const probe = await probeNativeHost(browser, { timeoutMs: 100, attempts: 1, budgetMs: 100 })
    expect(probe).toMatchObject({ ok: false, code: 'native-timeout' })
    expect(requests.map((req) => req.version)).toEqual([9])
  })

  it('falls back from v9 to v8 create on a 0.6.0 desktop', async () => {
    const { browser, requests } = fakeBrowser([
      {
        reply: (req) => ({
          version: req.version,
          type: 'error',
          requestId: req.requestId,
          message: 'Unsupported protocol version.',
        }),
      },
      {
        reply: (req) => ({
          version: 8,
          type: 'created',
          requestId: req.requestId,
          password: 'fictional-strong-password-1',
          handle,
        }),
      },
    ])

    const result = await requestCreate(browser, origin, { style: 'characters', size: 20 }, { timeoutMs: 200 })
    expect(result).toEqual({
      ok: true,
      created: { password: 'fictional-strong-password-1', handle },
    })
    expect(requests.map((req) => `${req.type}:${req.version}`)).toEqual(['create:9', 'create:8'])
  })
})

describe('one-click auto-launch when the desktop is closed', () => {
  it('launches Sesame once, waits for capabilities, and completes fill on retry', async () => {
    const { browser, requests } = fakeBrowser([
      {
        reply: (req) => ({
          version: req.version,
          type: 'fill-unavailable',
          requestId: req.requestId,
          reason: 'desktopUnavailable',
        }),
      },
      {
        reply: (req) => ({
          version: 1,
          type: 'activated',
          requestId: req.requestId,
          opened: true,
        }),
      },
      {
        reply: (req) => ({
          version: 9,
          type: 'capabilities',
          requestId: req.requestId,
          installed: true,
          desktopAvailable: false,
        }),
      },
      {
        reply: (req) => ({
          version: 9,
          type: 'capabilities',
          requestId: req.requestId,
          installed: true,
          desktopAvailable: true,
          locked: true,
        }),
      },
      { reply: (req) => ({ ...req, installed: true, desktopAvailable: true, locked: false }) },
      {
        reply: (req) => ({
          version: req.version,
          type: 'fill',
          requestId: req.requestId,
          username: 'casey@example.test',
          password: 'fictional-strong-password-1',
          matchKind: 'exact',
        }),
      },
    ])

    const result = await requestFill(browser, origin, { timeoutMs: 200, sleep: async () => {} })
    expect(result).toEqual({
      ok: true,
      credential: { username: 'casey@example.test', password: 'fictional-strong-password-1' },
      matchKind: 'exact',
    })
    expect(requests.map((req) => req.type)).toEqual(['fill', 'activate', 'capabilities', 'capabilities', 'capabilities', 'fill'])
  })

  it('auto-launches on totp and pending accepted, but not on background pending filled reports', async () => {
    const totp = fakeBrowser([
      {
        reply: (req) => ({
          version: req.version,
          type: 'totp-unavailable',
          requestId: req.requestId,
          reason: 'desktopUnavailable',
        }),
      },
      { reply: (req) => ({ version: 1, type: 'activated', requestId: req.requestId, opened: true }) },
      { reply: (req) => ({ version: 9, type: 'capabilities', requestId: req.requestId, installed: true, desktopAvailable: true, locked: false }) },
      { reply: (req) => ({ version: 4, type: 'totp', requestId: req.requestId, code: '482910', remainingSeconds: 22 }) },
    ])
    await expect(requestTotpCode(totp.browser, origin, { timeoutMs: 200, sleep: async () => {} }))
      .resolves.toEqual({ ok: true, totpCode: '482910', remainingSeconds: 22 })
    expect(totp.requests.map((req) => req.type)).toEqual(['totp', 'activate', 'capabilities', 'totp'])

    const accepted = fakeBrowser([
      { reply: (req) => ({ version: 8, type: 'pending-unavailable', requestId: req.requestId, reason: 'desktopUnavailable' }) },
      { reply: (req) => ({ version: 1, type: 'activated', requestId: req.requestId, opened: true }) },
      { reply: (req) => ({ version: 9, type: 'capabilities', requestId: req.requestId, installed: true, desktopAvailable: true, locked: false }) },
      { reply: (req) => ({ version: 8, type: 'pending-state', requestId: req.requestId, state: 'confirmed' }) },
    ])
    await expect(requestPending(accepted.browser, origin, handle, 'accepted', { timeoutMs: 200, sleep: async () => {} }))
      .resolves.toEqual({ ok: true, state: 'confirmed' })
    expect(accepted.requests.map((req) => req.type)).toEqual(['pending', 'activate', 'capabilities', 'pending'])

    const filled = fakeBrowser([
      { reply: (req) => ({ version: 8, type: 'pending-unavailable', requestId: req.requestId, reason: 'desktopUnavailable' }) },
    ])
    await expect(requestPending(filled.browser, origin, handle, 'filled', { timeoutMs: 200, sleep: async () => {} }))
      .resolves.toEqual({ ok: false, code: 'desktop-unavailable' })
    expect(filled.requests.map((req) => req.type)).toEqual(['pending'])
  })

  it('cancels promptly if aborted while waiting for Sesame to launch', async () => {
    const controller = new AbortController()
    const { browser, requests } = fakeBrowser([
      { reply: (req) => ({ version: req.version, type: 'fill-unavailable', requestId: req.requestId, reason: 'desktopUnavailable' }) },
      { reply: (req) => ({ version: 1, type: 'activated', requestId: req.requestId, opened: true }) },
      { reply: (req) => { controller.abort(); return { version: 9, type: 'capabilities', requestId: req.requestId, installed: true, desktopAvailable: false } } },
    ])

    await expect(requestFill(browser, origin, { timeoutMs: 200, signal: controller.signal, sleep: async () => {} }))
      .resolves.toEqual({ ok: false, code: 'cancelled' })
    expect(requests.map((req) => req.type)).toEqual(['fill', 'activate', 'capabilities'])
  })

  it('wakes up immediately when aborted mid-sleep during launch polling', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const controller = new AbortController()
      const { browser } = fakeBrowser([
        { reply: (req) => ({ version: req.version, type: 'fill-unavailable', requestId: req.requestId, reason: 'desktopUnavailable' }) },
        { reply: (req) => ({ version: 1, type: 'activated', requestId: req.requestId, opened: true }) },
      ])

      const pending = requestFill(browser, origin, { timeoutMs: 200, signal: controller.signal })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      controller.abort()
      await expect(pending).resolves.toEqual({ ok: false, code: 'cancelled' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('enforces a 20-second wall-clock deadline even when capability probes hang', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    try {
      const { browser } = fakeBrowser([
        { reply: (req) => ({ version: req.version, type: 'fill-unavailable', requestId: req.requestId, reason: 'desktopUnavailable' }) },
        { reply: (req) => ({ version: 1, type: 'activated', requestId: req.requestId, opened: true }) },
        {},
      ])

      let done = false
      const pending = requestFill(browser, origin, { timeoutMs: 200 }).finally(() => { done = true })
      await vi.advanceTimersByTimeAsync(19_999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expect(pending).resolves.toEqual({ ok: false, code: 'desktop-unavailable' })
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['approved', 'relocked'])('waits after a declined foreground request and sends once when %s', async (mode) => {
    const { browser, requests } = fakeBrowser([
      { failure: 'vault-locked' },
      { reply: (req) => ({ ...req, type: 'activated', opened: false }) },
      { reply: (req) => ({ ...req, installed: true, desktopAvailable: true, locked: true }) },
      { reply: (req) => ({ ...req, installed: true, desktopAvailable: true, locked: false }) },
      { reply: (req) => mode === 'approved'
        ? { version: req.version, requestId: req.requestId, type: 'fill', username: 'casey', password: 'fictional', matchKind: 'exact' }
        : { version: req.version, requestId: req.requestId, type: 'fill-unavailable', reason: 'locked' } },
    ])
    const result = await requestFill(browser, origin, { sleep: async () => {} })
    expect(result).toEqual(mode === 'approved'
      ? { ok: true, credential: { username: 'casey', password: 'fictional' }, matchKind: 'exact' }
      : { ok: false, code: 'vault-locked' })
    expect(requests.map((req) => req.type)).toEqual(['fill', 'activate', 'capabilities', 'capabilities', 'fill'])
    expect(requests[4]?.requestId).not.toBe(requests[0]?.requestId)
  })

  it.each(['offline', 'stale', 'malformed'])('stops after a declined activation when %s', async (mode) => {
    const failure = mode === 'offline' ? 'desktop-unavailable' : 'vault-locked'
    const { browser, requests } = fakeBrowser([
      { failure },
      { reply: (req) => ({
        ...req, type: 'activated', opened: false,
        requestId: mode === 'stale' ? 'unrelated' : req.requestId,
        ...(mode === 'malformed' ? { extra: true } : {}),
      }) },
      { failure: 'pairing-required' },
    ])
    await expect(requestFill(browser, origin, { sleep: async () => {} }))
      .resolves.toMatchObject({ ok: false, code: failure })
    expect(requests.map((req) => req.type)).toEqual(['fill', 'activate'])
  })

  it.each(['cancelled', 'pairing-required', 'desktop-unavailable'] as const)(
    'stops waiting after a declined foreground request when %s', async (reason) => {
      const controller = new AbortController()
      const { browser, requests } = fakeBrowser([
        { failure: 'vault-locked' },
        { reply: (req) => ({ ...req, type: 'activated', opened: false }) },
        reason === 'pairing-required' ? { failure: reason } :
          { reply: (req) => ({ ...req, installed: true, desktopAvailable: false }) },
      ])
      const result = await requestFill(browser, origin, {
        signal: controller.signal,
        sleep: async () => { if (reason === 'cancelled') controller.abort() },
      })
      expect(result).toEqual({ ok: false, code: reason })
      expect(requests.map((req) => req.type)).toEqual(
        reason === 'cancelled' ? ['fill', 'activate'] : ['fill', 'activate', 'capabilities'],
      )
    },
  )

  it('cancels during unlock without sending the operation again', async () => {
    const controller = new AbortController()
    const { browser, requests } = fakeBrowser([
      { reply: (req) => ({ version: req.version, requestId: req.requestId, type: 'fill-unavailable', reason: 'desktopUnavailable' }) },
      { reply: (req) => ({ ...req, type: 'activated', opened: true }) },
      { reply: (req) => ({ ...req, installed: true, desktopAvailable: true, locked: true }) },
    ])
    const result = await requestFill(browser, origin, {
      signal: controller.signal,
      sleep: async () => { if (requests.length === 3) controller.abort() },
    })
    expect(result).toEqual({ ok: false, code: 'cancelled' })
    expect(requests.map((request) => request.type)).toEqual(['fill', 'activate', 'capabilities'])
  })

  it('does not reopen the desktop if it locks after receiving the fill', async () => {
    const { browser, requests } = fakeBrowser([
      { reply: (req) => ({ version: req.version, requestId: req.requestId, type: 'fill-unavailable', reason: 'locked' }) },
    ])
    await expect(requestFill(browser, origin)).resolves.toEqual({ ok: false, code: 'vault-locked' })
    expect(requests).toHaveLength(1)
  })

  it.each([false, true])('rejects a ready reply delivered at the deadline after lock = %s', async (locked) => {
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    try {
      const { browser, requests } = fakeBrowser([
        { reply: (req) => ({ version: req.version, requestId: req.requestId, type: 'fill-unavailable', reason: 'desktopUnavailable' }) },
        { reply: (req) => ({ ...req, type: 'activated', opened: true }) },
        ...(locked ? [{ reply: (req: Record<string, unknown>) => ({ ...req, installed: true, desktopAvailable: true, locked: true }) }] : []),
        { reply: (req) => {
          now = locked ? 61_000 : 20_000
          return { ...req, installed: true, desktopAvailable: true, locked: false }
        } },
      ])
      const result = await requestFill(browser, origin, { sleep: async ms => { now += ms } })
      expect(requests.filter(request => request.type === 'fill')).toHaveLength(1)
      expect(result).toEqual({ ok: false, code: locked ? 'vault-locked' : 'desktop-unavailable' })
    } finally {
      clock.mockRestore()
    }
  })

  it('stops after 60 seconds of lock even when the last probe hangs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    try {
      const { browser, requests } = fakeBrowser([
        { reply: (req) => ({ version: req.version, requestId: req.requestId, type: 'fill-unavailable', reason: 'desktopUnavailable' }) },
        { reply: (req) => ({ ...req, type: 'activated', opened: true }) },
        { reply: (req) => ({ ...req, installed: true, desktopAvailable: true, locked: true }) },
        {},
      ])
      let done = false
      const pending = requestFill(browser, origin).finally(() => { done = true })
      await vi.advanceTimersByTimeAsync(60_999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expect(pending).resolves.toMatchObject({ ok: false, code: 'vault-locked' })
      expect(requests.filter((request) => request.type === 'fill')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects hidden bidi or format characters in v9 created username responses', () => {
    const req = makeCreateRequest(origin, { style: 'characters', size: 20 })
    const bad = safeNativeResponse({
      version: 9,
      type: 'created',
      requestId: req.requestId,
      password: 'fictional-strong-password-1',
      handle,
      username: 'casey\u202E@evil.test',
    }, req)
    expect(bad).toEqual({ ok: false, code: 'unsafe-response' })
  })
})

describe('overlay locked/offline labels, one-click flow, and card/create messages', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    overlayHost()?.remove()
    document.body.innerHTML = ''
    stubVisibilityObserver()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows locked label upfront and runs fill directly in one click instead of dead-ending on openDesktop', async () => {
    const roots = captureShadow()
    document.body.innerHTML = '<input type="text" autocomplete="username" /><input type="password" name="password" />'
    giveInputsLayout()
    const onFillRequest = vi.fn().mockResolvedValue({ state: 'filled', usernameFilled: true, passwordFilled: true, matchKind: 'exact' })
    const onOpenDesktop = vi.fn()
    const onConnectionCheck = vi.fn().mockResolvedValue({ state: 'desktop-locked' })

    const detach = attachInlineButton({
      onFillRequest,
      onConnectionCheck,
      onOpenDesktop,
      onFillIdentityRequest: vi.fn(),
      onFillCardRequest: vi.fn(),
      onFillOneTimeCodeRequest: vi.fn(),
    })

    document.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await vi.waitFor(() => {
      const labels = roots.flatMap((root) => [...root.querySelectorAll('button')]).map((b) => b.textContent)
      expect(labels).toContain('Unlock Sesame to fill')
    })

    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    const button = roots.flatMap((root) => [...root.querySelectorAll('button')])
      .find((b) => b.textContent === 'Unlock Sesame to fill') as HTMLButtonElement
    await vi.waitFor(() => expect(button.disabled).toBe(false))

    trustedClick(button)
    await vi.waitFor(() => expect(onFillRequest).toHaveBeenCalledTimes(1))
    expect(onOpenDesktop).not.toHaveBeenCalled()
    detach()
  })

  it('maps card failure codes and email-filled registration outcomes cleanly', () => {
    expect(cardFillMessage({ ok: false, code: 'desktop-unavailable' })).toBe('Open Sesame, then try again.')
    expect(cardFillMessage({ ok: false, code: 'vault-locked' })).toBe('Unlock Sesame, then try again.')
    expect(cardFillMessage({ ok: false, code: 'no-match' })).toBe('Add a card in Sesame.')
    expect(cardFillMessage({ ok: false, code: 'approval-timeout' })).toBe('Try again and approve the request in Sesame.')
    expect(cardFillMessage({ ok: false, code: 'protocol-mismatch' })).toBe('Update Sesame to fill this card.')

    expect(createMessage({ ok: true, usernameFilled: true })).toContain('email and password')
    expect(createMessage({ ok: false, code: 'locked' })).toBe('Unlock Sesame, then try again.')
    expect(createMessage({ ok: false, code: 'timeout' })).toBe('Check your vault before trying again.')
    expect(generatedMessage({ state: 'created', usernameFilled: true })).toContain('email and password')
  })

  it('routes closed-popup TOTP, change, and lookalike failures through surface-specific messages', () => {
    const roots = captureShadow()
    document.body.innerHTML = '<input autocomplete="one-time-code" />'
    giveInputsLayout()
    const detach = attachInlineButton({
      onFillRequest: vi.fn(),
      onConnectionCheck: vi.fn(),
      onOpenDesktop: vi.fn(),
      onFillIdentityRequest: vi.fn(),
      onFillCardRequest: vi.fn(),
      onFillOneTimeCodeRequest: vi.fn(),
    })

    document.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(showFillStatus({ state: 'unavailable', code: 'no-match', surface: 'totp' })).toBe(true)
    const statusText = () => roots.flatMap((root) => [...root.querySelectorAll('[role="status"]')])
      .map((node) => node.textContent ?? '')
      .join('')
    expect(statusText()).toBe('Check the code for this site in Sesame.')

    expect(showFillStatus({ state: 'unavailable', code: 'approval-declined', surface: 'change' })).toBe(true)
    expect(statusText()).toBe('Change declined. Nothing changed.')

    expect(showFillStatus({ state: 'unavailable', code: 'lookalike-domain', lookalike: 'northwind.example', surface: 'change' })).toBe(true)
    expect(statusText()).toContain('northwind.example')
    detach()
  })
})
