import { describe, expect, it, vi } from 'vitest'
import {
  answerPasskeyPort, PASSKEY_PAGE_SCRIPT_ID, PASSKEY_RELAY_SCRIPT_ID, syncPasskeyScripts,
} from '../../src/background/passkeys'
import { requestPasskey } from '../../src/background/native-connection'
import type { InlineSettings } from '../../src/permissions/inline-access'
import type { Browser, NativePort } from '../../src/platform/chrome'
import vectors from '../../contracts/browser/v11/vectors.json'

const origin = 'https://login.harbor.example'
const passkey = vectors.requestCases.find(({ name }) => name === 'use any passkey')!.message.passkey!
const used = vectors.responseCases.find(({ name }) => name === 'passkey used')!.message.passkey!
const sender = { url: `${origin}/sign-in`, origin, frameId: 0, tab: { id: 4, active: true } }
const settings: InlineSettings = {
  version: 2, pausedOrigins: [], onboardingDismissed: true, cardSuggestionsEnabled: true, passkeysEnabled: true,
}

type Reply = (request: Record<string, unknown>, send: (message: unknown) => void, port: { failure?: string }) => void

function desktop(reply: Reply) {
  const requests: Record<string, unknown>[] = []
  const closed = vi.fn()
  const connectNative = () => {
    const listeners: Array<(message: unknown) => void> = []
    const port: { failure?: string } & Record<string, unknown> = {
      postMessage(request: Record<string, unknown>) {
        requests.push(request)
        reply(request, (message) => listeners.forEach((listener) => listener({
          version: request.version, requestId: request.requestId, ...message as object,
        })), port)
      },
      disconnect: closed,
      onMessage: { addListener: (listener: (message: unknown) => void) => listeners.push(listener), removeListener() {} },
      onDisconnect: { addListener() {}, removeListener() {} },
    }
    return port as unknown as NativePort
  }
  const browser = { runtime: { connectNative } } as unknown as Browser
  return { browser, requests, closed }
}

const signsIn: Reply = (_request, send) => send({ type: 'passkey-used', passkey: used })

async function ask(options: {
  sender?: object
  message?: unknown
  settings?: Partial<InlineSettings>
  reply?: Reply
} = {}) {
  const host = desktop(options.reply ?? signsIn)
  const messages: Array<(message: unknown) => void> = []
  const disconnects: Array<() => void> = []
  const postMessage = vi.fn()
  const port = {
    sender: { ...sender, ...options.sender },
    postMessage,
    onMessage: { addListener: (listener: (message: unknown) => void) => messages.push(listener) },
    onDisconnect: { addListener: (listener: () => void) => disconnects.push(listener) },
  } as unknown as chrome.runtime.Port
  answerPasskeyPort(host.browser, port, async () => ({ ...settings, ...options.settings }))
  const message = options.message ?? { operation: 'passkey-use', passkey }
  messages.forEach((listener) => listener(message))
  await new Promise((resolve) => setTimeout(resolve, 5))
  return { ...host, postMessage, leave: () => disconnects.forEach((listener) => listener()) }
}

describe('a passkey request from a page', () => {
  it('reaches the desktop with the origin the browser reports', async () => {
    const { requests, postMessage } = await ask()
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ version: 11, type: 'passkey-use', origin, passkey })
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ answer: used })
  })

  it.each([
    ['a frame', { sender: { frameId: 3 } }],
    ['a background tab', { sender: { tab: { id: 4, active: false } } }],
    ['a sandboxed page', { sender: { origin: 'null' } }],
    ['a site you paused', { settings: { pausedOrigins: [origin] } }],
    ['any page while passkeys are off', { settings: { passkeysEnabled: false } }],
    ['a page that names its own origin', { message: { operation: 'passkey-use', passkey: { ...passkey, origin } } }],
    ['a page that asks for something else', { message: { operation: 'fill', passkey } }],
  ])('never reaches the desktop from %s', async (_name, options) => {
    const { requests, postMessage } = await ask(options)
    expect(requests).toHaveLength(0)
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ answer: null })
  })

  it.each(['noMatch', 'approvalDeclined', 'approvalTimeout'])('goes back to the browser when the desktop answers %s', async (reason) => {
    const { postMessage } = await ask({ reply: (_request, send) => send({ type: 'passkey-unavailable', reason }) })
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ answer: null })
  })

  it('goes back to the browser when an older desktop does not know passkeys', async () => {
    const { postMessage } = await ask({ reply: (_request, send) => send({ type: 'error', message: 'Unsupported protocol version.' }) })
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ answer: null })
  })

  it('closes the desktop approval when the page cancels', async () => {
    const { closed, leave, postMessage } = await ask({ reply: () => {} })
    expect(closed).not.toHaveBeenCalled()
    leave()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(closed).toHaveBeenCalled()
    expect(postMessage).not.toHaveBeenCalled()
  })
})

describe('a passkey request while Sesame is not ready', () => {
  it('does not start a closed desktop', async () => {
    const { browser, requests } = desktop((_request, send) => send({ type: 'passkey-unavailable', reason: 'desktopUnavailable' }))
    expect(await requestPasskey(browser, origin, 'passkey-use', passkey)).toEqual({ ok: false, code: 'desktop-unavailable' })
    expect(requests).toHaveLength(1)
  })

  it('waits for you to unlock a running desktop', async () => {
    let locked = true
    const { browser, requests } = desktop((request, send, port) => {
      if (request.type === 'activate') return send({ type: 'activated', opened: true })
      if (request.type === 'capabilities') {
        locked = false
        return send({ type: 'capabilities', installed: true, desktopAvailable: true, locked })
      }
      if (!locked) return signsIn(request, send, port)
      port.failure = 'vault-locked'
      send({ type: 'passkey-unavailable', reason: 'locked' })
    })
    expect(await requestPasskey(browser, origin, 'passkey-use', passkey, { sleep: async () => {} })).toEqual({ ok: true, passkey: used })
    expect(requests.map(({ type }) => type)).toEqual(['passkey-use', 'activate', 'capabilities', 'passkey-use'])
  })
})

describe('the scripts that step in on pages', () => {
  function scripting(registered: { id: string; matches?: string[] }[] = []) {
    return {
      getRegisteredContentScripts: vi.fn(async () => registered),
      registerContentScripts: vi.fn(async () => {}),
      unregisterContentScripts: vi.fn(async () => {}),
    }
  }
  const both = (matches: string[]) => [PASSKEY_RELAY_SCRIPT_ID, PASSKEY_PAGE_SCRIPT_ID].map((id) => ({ id, matches }))

  it('are absent until passkeys are turned on', async () => {
    const api = scripting()
    await syncPasskeyScripts(api as never, [])
    expect(api.registerContentScripts).not.toHaveBeenCalled()
  })

  it('run before the page, in the top page only', async () => {
    const api = scripting()
    await syncPasskeyScripts(api as never, ['https://*/*'])
    const common = { matches: ['https://*/*'], runAt: 'document_start', allFrames: false }
    expect(api.registerContentScripts).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ ...common, js: ['passkeys-relay.js'], world: 'ISOLATED' }),
      expect.objectContaining({ ...common, js: ['passkeys-page.js'], world: 'MAIN' }),
    ])
  })

  it('stay as they are when nothing changed and go away when passkeys are turned off', async () => {
    const api = scripting(both(['https://*/*']))
    await syncPasskeyScripts(api as never, ['https://*/*'])
    expect(api.unregisterContentScripts).not.toHaveBeenCalled()
    await syncPasskeyScripts(api as never, [])
    expect(api.unregisterContentScripts).toHaveBeenCalledExactlyOnceWith({ ids: [PASSKEY_RELAY_SCRIPT_ID, PASSKEY_PAGE_SCRIPT_ID] })
    expect(api.registerContentScripts).not.toHaveBeenCalled()
  })
})
