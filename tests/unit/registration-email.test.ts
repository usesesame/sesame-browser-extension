// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  armSignupUsernameCapture,
  fillGeneratedRegistration,
  fillRegistrationSurface,
} from '../../src/content/registration'
import { createGeneratedPasswords } from '../../src/background/generated-passwords'
import { createPendingStore } from '../../src/background/pending-passwords'
import type { Browser, NativePort } from '../../src/platform/chrome'

const origin = 'https://signup.example.test'
const token = 'registration-token-0123456789'
const password = 'fictional-strong-password-1'
const handle = 'fictional-handle-for-examples-only-AAAAAAAA'

function giveLayout(element: Element) {
  element.getBoundingClientRect = () => ({
    width: 220, height: 34, top: 0, left: 0, right: 220, bottom: 34, x: 0, y: 0, toJSON: () => ({}),
  }) as DOMRect
}

function render(markup: string) {
  document.body.innerHTML = markup
  for (const input of Array.from(document.querySelectorAll('input'))) {
    giveLayout(input)
  }
}

beforeEach(() => {
  vi.stubGlobal('location', { protocol: 'https:', origin })
  vi.stubGlobal('getComputedStyle', (element: Element) => ({
    display: element instanceof HTMLInputElement && (element.type === 'hidden' || element.hidden) ? 'none' : 'block',
    visibility: 'visible',
    opacity: '1',
  }))
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('registration email and username fill', () => {
  it('fills visible email, confirm-email, and password fields in one step', () => {
    render(`
      <form id="signup">
        <input id="email" name="email" type="email" autocomplete="email" />
        <input id="confirm_email" name="confirm_email" type="email" />
        <input id="pw" name="password" type="password" autocomplete="new-password" />
        <input id="pw2" name="confirm_password" type="password" autocomplete="new-password" />
      </form>
    `)

    expect(fillGeneratedRegistration(origin, token, null, 'prepare')).toMatchObject({ ok: true })
    const outcome = fillGeneratedRegistration(origin, token, password, 'fill', 'casey@example.test')
    expect(outcome).toEqual({
      version: 1,
      ok: true,
      code: 'registration-filled',
      fieldsFilled: 2,
      usernameFilled: true,
    })
    expect((document.getElementById('email') as HTMLInputElement).value).toBe('casey@example.test')
    expect((document.getElementById('confirm_email') as HTMLInputElement).value).toBe('casey@example.test')
    expect((document.getElementById('pw') as HTMLInputElement).value).toBe(password)
    expect((document.getElementById('pw2') as HTMLInputElement).value).toBe(password)
  })

  it('fills a non-form SPA signup container and skips honeypots and invite fields', () => {
    render(`
      <div class="signup-card">
        <div aria-hidden="true"><input id="trap" name="email" type="email" /></div>
        <div class="field"><input id="account_email" name="email" type="email" /></div>
        <div class="field"><input id="invite_friend" name="friend_email" type="email" placeholder="Invite a friend" /></div>
        <div class="password-group">
          <input id="new_pw" name="new_password" type="password" autocomplete="new-password" />
          <input id="confirm_pw" name="confirm_password" type="password" autocomplete="new-password" />
        </div>
      </div>
    `)

    const outcome = fillRegistrationSurface(origin, password, 'casey@example.test')
    expect(outcome).toMatchObject({ ok: true, fieldsFilled: 2, usernameFilled: true })
    expect((document.getElementById('trap') as HTMLInputElement).value).toBe('')
    expect((document.getElementById('account_email') as HTMLInputElement).value).toBe('casey@example.test')
    expect((document.getElementById('invite_friend') as HTMLInputElement).value).toBe('')
    expect((document.getElementById('new_pw') as HTMLInputElement).value).toBe(password)
  })

  it('prefers the username input when the chosen identifier has no at sign', () => {
    render(`
      <form id="signup">
        <input id="email" name="email" type="email" autocomplete="email" />
        <input id="handle" name="username" type="text" autocomplete="username" />
        <input id="pw" name="password" type="password" autocomplete="new-password" />
      </form>
    `)

    const outcome = fillRegistrationSurface(origin, password, 'casey.handle')
    expect(outcome).toMatchObject({ ok: true, fieldsFilled: 1, usernameFilled: true })
    expect((document.getElementById('handle') as HTMLInputElement).value).toBe('casey.handle')
    expect((document.getElementById('email') as HTMLInputElement).value).toBe('')
  })

  it('does not write a non-email handle into an email-only field while still filling the password', () => {
    render(`
      <form id="signup">
        <input id="email" name="email" type="email" autocomplete="email" />
        <input id="pw" name="password" type="password" autocomplete="new-password" />
      </form>
    `)

    const outcome = fillRegistrationSurface(origin, password, 'casey.handle')
    expect(outcome).toEqual({
      version: 1,
      ok: true,
      code: 'registration-filled',
      fieldsFilled: 1,
    })
    expect((document.getElementById('email') as HTMLInputElement).value).toBe('')
    expect((document.getElementById('pw') as HTMLInputElement).value).toBe(password)
  })

  it('still fills password fields on a password-only signup step when username is provided', () => {
    render(`
      <form id="step2">
        <input id="pw" name="new_password" type="password" autocomplete="new-password" />
        <input id="pw2" name="confirm_password" type="password" autocomplete="new-password" />
      </form>
    `)

    const outcome = fillRegistrationSurface(origin, password, 'casey@example.test')
    expect(outcome).toEqual({
      version: 1,
      ok: true,
      code: 'registration-filled',
      fieldsFilled: 2,
    })
    expect((document.getElementById('pw') as HTMLInputElement).value).toBe(password)
    expect((document.getElementById('pw2') as HTMLInputElement).value).toBe(password)
  })

  it('ignores a username carrying control or format characters and still fills the password', () => {
    render(`
      <form id="signup">
        <input id="email" name="email" type="email" autocomplete="email" />
        <input id="pw" name="new_password" type="password" autocomplete="new-password" />
      </form>
    `)

    for (const bad of ['bad\nemail@example.test', 'bad\u200B@example.test', 'bad\u202E@example.test', 'bad\u0085@example.test']) {
      const outcome = fillRegistrationSurface(origin, password, bad)
      expect(outcome).toEqual({
        version: 1,
        ok: true,
        code: 'registration-filled',
        fieldsFilled: 1,
      })
      expect((document.getElementById('email') as HTMLInputElement).value).toBe('')
      expect((document.getElementById('pw') as HTMLInputElement).value).toBe(password)
    }
  })

  it('skips an email or username field whose maxLength is shorter than the chosen value', () => {
    render(`
      <form id="signup">
        <input id="username" name="username" type="text" autocomplete="username" maxlength="12" />
        <input id="pw" name="new_password" type="password" autocomplete="new-password" />
        <input id="pw2" name="confirm_password" type="password" autocomplete="new-password" />
      </form>
    `)

    const outcome = fillRegistrationSurface(origin, password, 'casey.long.name@example.test')
    expect(outcome).toEqual({
      version: 1,
      ok: true,
      code: 'registration-filled',
      fieldsFilled: 2,
    })
    expect((document.getElementById('username') as HTMLInputElement).value).toBe('')
    expect((document.getElementById('pw') as HTMLInputElement).value).toBe(password)
    expect((document.getElementById('pw2') as HTMLInputElement).value).toBe(password)
  })
})

describe('post-submit signup username capture without storage persistence', () => {
  function fakeSessionStorage() {
    const data: Record<string, unknown> = {}
    return {
      data,
      area: {
        get: async (key: string) => ({ [key]: data[key] }),
        set: async (entries: Record<string, unknown>) => { Object.assign(data, entries) },
        remove: async (key: string) => { delete data[key] },
      } as unknown as chrome.storage.StorageArea,
    }
  }

  function fakePendingBrowser(): { browser: Browser; sent: Record<string, unknown>[] } {
    const sent: Record<string, unknown>[] = []
    const browser: Browser = {
      runtime: {
        getManifest: () => ({ version: '0.3.1' }),
        getURL: (path) => path,
        connectNative: () => {
          const listeners: Array<(message: unknown) => void> = []
          const port: NativePort = {
            name: 'app.usesesame.browser',
            postMessage(message) {
              const req = message as Record<string, unknown>
              sent.push(req)
              queueMicrotask(() => {
                listeners.forEach((listener) => listener({
                  version: req.version,
                  type: 'pending-state',
                  requestId: req.requestId,
                  state: 'confirmed',
                }))
              })
            },
            disconnect: () => {},
            onMessage: { addListener: (cb) => { listeners.push(cb) }, removeListener: () => {} },
            onDisconnect: { addListener: () => {}, removeListener: () => {} },
          }
          return port
        },
      },
      tabs: { query: async () => [] },
      scripting: { executeScript: async () => [] },
    }
    return { browser, sent }
  }

  it('captures the submitted username in memory only and uses it when the page already navigated', async () => {
    render(`
      <form id="signup">
        <input id="email" name="email" type="email" autocomplete="email" />
        <input id="pw" name="new_password" type="password" autocomplete="new-password" />
      </form>
    `)
    ;(document.getElementById('email') as HTMLInputElement).value = 'typed@example.test'
    ;(document.getElementById('pw') as HTMLInputElement).value = password

    const captured: string[] = []
    expect(armSignupUsernameCapture(origin, (value) => captured.push(value))).toBe(true)
    document.getElementById('signup')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(captured).toEqual(['typed@example.test'])

    const storage = fakeSessionStorage()
    const { browser, sent } = fakePendingBrowser()
    const armSpy = vi.fn(async () => {})
    const generated = createGeneratedPasswords({
      coordinator: {
        changePasswordActivePage: vi.fn(),
        createPasswordActivePage: vi.fn(async () => ({
          ok: true as const,
          tabId: 7,
          origin,
          handle,
          fieldsFilled: 2,
          usernameFilled: false,
          usernameAttached: false,
        })),
      },
      store: createPendingStore(storage.area),
      browser,
      tabOrigin: async () => origin,
      captureUsername: async () => '',
      armSignupUsernameCapture: armSpy,
    })

    await generated.create({ style: 'characters', size: 20 })
    expect(armSpy).toHaveBeenCalledWith(7, origin)

    await expect(generated.recordSubmittedUsername(7, origin, captured[0])).resolves.toBe(true)
    expect(JSON.stringify(storage.data)).not.toContain('typed@example.test')

    await expect(generated.accept(7)).resolves.toEqual({ state: 'confirmed' })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      type: 'pending',
      action: 'accepted',
      handle,
      username: 'typed@example.test',
    })
  })

  it('does not arm submit capture when desktop already attached the chosen email during create', async () => {
    const storage = fakeSessionStorage()
    const { browser } = fakePendingBrowser()
    const armSpy = vi.fn(async () => {})
    const generated = createGeneratedPasswords({
      coordinator: {
        changePasswordActivePage: vi.fn(),
        createPasswordActivePage: vi.fn(async () => ({
          ok: true as const,
          tabId: 7,
          origin,
          handle,
          fieldsFilled: 2,
          usernameFilled: true,
          usernameAttached: true,
        })),
      },
      store: createPendingStore(storage.area),
      browser,
      tabOrigin: async () => origin,
      captureUsername: async () => '',
      armSignupUsernameCapture: armSpy,
    })

    await generated.create({ style: 'characters', size: 20 })
    expect(armSpy).not.toHaveBeenCalled()
  })

  it('arms submit capture when desktop attached a username that the site field could not accept', async () => {
    const storage = fakeSessionStorage()
    const { browser } = fakePendingBrowser()
    const armSpy = vi.fn(async () => {})
    const generated = createGeneratedPasswords({
      coordinator: {
        changePasswordActivePage: vi.fn(),
        createPasswordActivePage: vi.fn(async () => ({
          ok: true as const,
          tabId: 7,
          origin,
          handle,
          fieldsFilled: 1,
          usernameFilled: false,
          usernameAttached: true,
        })),
      },
      store: createPendingStore(storage.area),
      browser,
      tabOrigin: async () => origin,
      captureUsername: async () => '',
      armSignupUsernameCapture: armSpy,
    })

    await generated.create({ style: 'characters', size: 20 })
    expect(armSpy).toHaveBeenCalledWith(7, origin)
  })

  it('never captures unsubmitted input on pagehide, keeps capture active across corrected submits, and skips invite fields', () => {
    render(`
      <form id="signup">
        <input id="invite" name="friend_email" type="email" placeholder="Invite a friend" />
        <input id="email" name="email" type="email" autocomplete="email" />
        <input id="pw" name="new_password" type="password" autocomplete="new-password" />
      </form>
    `)
    ;(document.getElementById('invite') as HTMLInputElement).value = 'friend@example.test'
    ;(document.getElementById('email') as HTMLInputElement).value = 'abandoned@example.test'

    const captured: string[] = []
    armSignupUsernameCapture(origin, (value) => captured.push(value))
    window.dispatchEvent(new Event('pagehide'))
    expect(captured).toEqual([])
    document.getElementById('signup')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(captured).toEqual([])

    armSignupUsernameCapture(origin, (value) => captured.push(value))
    ;(document.getElementById('email') as HTMLInputElement).value = ''
    document.getElementById('signup')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(captured).toEqual([])

    ;(document.getElementById('email') as HTMLInputElement).value = 'first@example.test'
    document.getElementById('signup')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    ;(document.getElementById('email') as HTMLInputElement).value = 'final@example.test'
    document.getElementById('signup')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(captured).toEqual(['first@example.test', 'final@example.test'])
  })

  it('ignores submits from unrelated forms on the page without disarming signup capture', () => {
    render(`
      <form id="search"><input name="q" type="search" /></form>
      <form id="signup">
        <input id="email" name="email" type="email" autocomplete="email" />
        <input id="pw" name="new_password" type="password" autocomplete="new-password" />
      </form>
    `)

    const captured: string[] = []
    armSignupUsernameCapture(origin, (value) => captured.push(value))
    document.getElementById('search')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(captured).toEqual([])

    ;(document.getElementById('email') as HTMLInputElement).value = 'real@example.test'
    document.getElementById('search')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(captured).toEqual([])

    document.getElementById('signup')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(captured).toEqual(['real@example.test'])
  })

  it('rejects hidden format characters in submitted usernames', async () => {
    const storage = fakeSessionStorage()
    const { browser } = fakePendingBrowser()
    const generated = createGeneratedPasswords({
      coordinator: {
        changePasswordActivePage: vi.fn(),
        createPasswordActivePage: vi.fn(async () => ({
          ok: true as const,
          tabId: 7,
          origin,
          handle,
          fieldsFilled: 2,
          usernameFilled: false,
          usernameAttached: false,
        })),
      },
      store: createPendingStore(storage.area),
      browser,
      tabOrigin: async () => origin,
      captureUsername: async () => '',
    })

    await generated.create({ style: 'characters', size: 20 })
    await expect(generated.recordSubmittedUsername(7, origin, 'bad\u200B@example.test')).resolves.toBe(false)
    await expect(generated.recordSubmittedUsername(7, origin, 'bad\u202E@example.test')).resolves.toBe(false)
  })
})
