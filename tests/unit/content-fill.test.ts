import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Browser, ScriptInjectionDetails } from '../../src/platform/chrome'

const native = vi.hoisted(() => ({
  requestFill: vi.fn(),
  requestIdentityFill: vi.fn(),
  requestCardFill: vi.fn(),
  requestTotpCode: vi.fn(),
}))

vi.mock('../../src/background/native-connection', () => ({
  probeNativeHost: vi.fn(),
  requestFill: native.requestFill,
  requestIdentityFill: native.requestIdentityFill,
  requestCardFill: native.requestCardFill,
  requestTotpCode: native.requestTotpCode,
}))

import { createCoordinator, type Coordinator } from '../../src/background/coordinator'
import { contentFillHandlers, isContentFillType, routeContentFill, type ContentFillHandlers, type ContentFillType } from '../../src/background/content-fill'
import type { ExpectedPage } from '../../src/background/tab-context'

const askingOrigin = 'https://bank.example.test'
const otherOrigin = 'https://elsewhere.example.test'
const askingTab = 4
const otherTab = 9

const contentTypes: ContentFillType[] = [
  'sesame:autofill',
  'sesame:autofill-identity',
  'sesame:autofill-card',
  'sesame:autofill-one-time-code',
]

const topSender = { frameId: 0, url: `${askingOrigin}/sign-in`, tab: { id: askingTab, active: true } }

function handlers(): ContentFillHandlers & Record<keyof ContentFillHandlers, ReturnType<typeof vi.fn>> {
  return {
    login: vi.fn().mockResolvedValue('login'),
    identity: vi.fn().mockResolvedValue('identity'),
    card: vi.fn().mockResolvedValue('card'),
    oneTimeCode: vi.fn().mockResolvedValue('oneTimeCode'),
  }
}

describe('content fill routing', () => {
  it.each([
    ['sesame:autofill', 'login'],
    ['sesame:autofill-identity', 'identity'],
    ['sesame:autofill-card', 'card'],
    ['sesame:autofill-one-time-code', 'oneTimeCode'],
  ] as const)('passes the tab that sent %s to the %s fill', async (type, handler) => {
    const fills = handlers()

    await expect(routeContentFill(type, topSender, false, fills)).resolves.toBe(handler)

    expect(fills[handler]).toHaveBeenCalledWith({ tabId: askingTab, origin: askingOrigin })
    for (const name of Object.keys(fills) as Array<keyof ContentFillHandlers>) {
      if (name !== handler) expect(fills[name]).not.toHaveBeenCalled()
    }
  })

  it.each([
    ['a background tab', { ...topSender, tab: { id: askingTab, active: false } }, false],
    ['a child frame', { ...topSender, frameId: 3 }, false],
    ['a sender with no tab id', { ...topSender, tab: { active: true } }, false],
    ['a sender with no address', { frameId: 0, tab: { id: askingTab, active: true } }, false],
    ['a sender with a bad address', { ...topSender, url: 'not a url' }, false],
    ['a sender with an insecure address', { ...topSender, url: 'http://bank.example.test/sign-in' }, false],
    ['an extension page', topSender, true],
  ])('refuses %s without starting a fill', async (_name, sender, fromExtensionPage) => {
    for (const type of contentTypes) {
      const fills = handlers()

      const result = await routeContentFill(type, sender, fromExtensionPage, fills)

      expect(result).toEqual(type === 'sesame:autofill'
        ? { state: 'unavailable', code: 'page-changed' }
        : { ok: false, code: 'page-changed' })
      for (const fill of Object.values(fills)) expect(fill).not.toHaveBeenCalled()
    }
  })

  it('knows every fill message the content script sends', () => {
    const content = readFileSync(join(import.meta.dirname, '../../src/content/main.ts'), 'utf8')
    const sent = [...content.matchAll(/type: '(sesame:autofill[a-z-]*)'/g)].map((match) => match[1])

    expect(sent.sort()).toEqual([...contentTypes].sort())
    for (const type of sent) expect(isContentFillType(type)).toBe(true)
    expect(isContentFillType('sesame:create-password')).toBe(false)
    expect(isContentFillType('toString')).toBe(false)
  })

  it('leaves no branch in the background that answers a content fill without the sender check', () => {
    const background = readFileSync(join(import.meta.dirname, '../../src/background/main.ts'), 'utf8')

    for (const type of contentTypes) expect(background).not.toContain(`'${type}'`)
    expect(background).toMatch(/isContentFillType\(message\?\.type\)/)
  })
})

describe('content fill handlers', () => {
  const page: ExpectedPage = { tabId: askingTab, origin: askingOrigin }
  const loginContext = { phase: { name: 'complete' } } as never

  function fakeCoordinator() {
    return {
      fillActivePage: vi.fn().mockResolvedValue(loginContext),
      fillIdentityActivePage: vi.fn().mockResolvedValue({ ok: true, filledFields: [] }),
      fillCardActivePage: vi.fn().mockResolvedValue({ ok: true, filledFields: [] }),
      fillOneTimeCodeActivePage: vi.fn().mockResolvedValue({ ok: true, remainingSeconds: 20 }),
    }
  }

  it('passes the asking page to every coordinator fill', async () => {
    const coordinator = fakeCoordinator()
    const loginFinished = vi.fn().mockReturnValue('public login result')
    const handlers = contentFillHandlers({ coordinator, cardSuggestionsEnabled: async () => true, loginFinished })

    await expect(handlers.login(page)).resolves.toBe('public login result')
    await handlers.identity(page)
    await handlers.card(page)
    await handlers.oneTimeCode(page)

    expect(coordinator.fillActivePage).toHaveBeenCalledWith(undefined, page)
    expect(loginFinished).toHaveBeenCalledWith(loginContext)
    expect(coordinator.fillIdentityActivePage).toHaveBeenCalledWith(undefined, page)
    expect(coordinator.fillCardActivePage).toHaveBeenCalledWith(undefined, page)
    expect(coordinator.fillOneTimeCodeActivePage).toHaveBeenCalledWith(undefined, page)
  })

  it('refuses a card fill while card suggestions are off', async () => {
    const coordinator = fakeCoordinator()
    const handlers = contentFillHandlers({ coordinator, cardSuggestionsEnabled: async () => false, loginFinished: vi.fn() })

    await expect(handlers.card(page)).resolves.toEqual({ ok: false, code: 'card-suggestions-disabled' })
    expect(coordinator.fillCardActivePage).not.toHaveBeenCalled()
  })

  it('builds the background handlers from this module', () => {
    const background = readFileSync(join(import.meta.dirname, '../../src/background/main.ts'), 'utf8')

    expect(background).toMatch(/routeContentFill\(message\.type, sender, fromExtensionPage, contentFillHandlers\(\{/)
  })
})

type TabAnswer = { id: number; url: string }

function browserWithTabs(...answers: TabAnswer[]): Browser {
  const query = vi.fn()
  for (const answer of answers) query.mockResolvedValueOnce([answer])
  query.mockResolvedValue([answers[answers.length - 1]])
  return {
    runtime: {
      getManifest: () => ({ version: '0.1.0' }),
      getURL: (path) => path,
      connectNative: vi.fn(),
    },
    tabs: { query },
    scripting: {
      executeScript: vi.fn(async (details: ScriptInjectionDetails<unknown>) => {
        if ('files' in details) return []
        if (details.func.name === 'invokeBridgeInspection') {
          return [{ frameId: 0, result: { ok: true, surface: { ok: true, origin: askingOrigin }, hasPasswordField: true, hasUsernameField: true } }]
        }
        const phase = details.args?.[4]
        return [{ result: { ok: true, usernameFilled: phase !== 'clear', passwordFilled: phase !== 'clear' } }]
      }) as unknown as Browser['scripting']['executeScript'],
    },
  }
}

function writes(browser: Browser): unknown[] {
  return (browser.scripting.executeScript as unknown as ReturnType<typeof vi.fn>).mock.calls
    .map(([details]) => details as ScriptInjectionDetails<unknown>)
    .filter((details) => !('files' in details) && details.func.name === 'invokeBridgeFill' && details.args?.[4] === 'fill')
}

const asking: ExpectedPage = { tabId: askingTab, origin: askingOrigin }

const fills: Array<[string, (coordinator: Coordinator) => Promise<unknown>, unknown]> = [
  ['login', (coordinator) => coordinator.fillActivePage(undefined, asking), { phase: { name: 'failed', code: 'page-changed' } }],
  ['identity', (coordinator) => coordinator.fillIdentityActivePage(undefined, asking), { ok: false, code: 'page-changed' }],
  ['card', (coordinator) => coordinator.fillCardActivePage(undefined, asking), { ok: false, code: 'page-changed' }],
  ['one-time code', (coordinator) => coordinator.fillOneTimeCodeActivePage(undefined, asking), { ok: false, code: 'page-changed' }],
]

beforeEach(() => {
  for (const request of Object.values(native)) request.mockReset()
  native.requestFill.mockResolvedValue({ ok: true, credential: { username: 'jamie', password: 'fictional-pass' }, matchKind: 'exact' })
})

describe('a fill bound to the tab that asked', () => {
  it.each(fills)('refuses a %s fill when another tab became active before the check', async (_kind, run, refused) => {
    const browser = browserWithTabs({ id: otherTab, url: `${otherOrigin}/` })

    await expect(run(createCoordinator(browser))).resolves.toEqual(refused)

    for (const request of Object.values(native)) expect(request).not.toHaveBeenCalled()
    expect(browser.scripting.executeScript).not.toHaveBeenCalled()
  })

  it.each(fills)('refuses a %s fill when the asking tab moved to another site', async (_kind, run, refused) => {
    const browser = browserWithTabs({ id: askingTab, url: `${otherOrigin}/` })

    await expect(run(createCoordinator(browser))).resolves.toEqual(refused)

    for (const request of Object.values(native)) expect(request).not.toHaveBeenCalled()
    expect(browser.scripting.executeScript).not.toHaveBeenCalled()
  })

  it('writes nothing when another tab becomes active while the desktop asks', async () => {
    const browser = browserWithTabs(
      { id: askingTab, url: `${askingOrigin}/sign-in` },
      { id: otherTab, url: `${otherOrigin}/` },
    )

    await expect(createCoordinator(browser).fillActivePage(undefined, asking))
      .resolves.toEqual({ phase: { name: 'failed', code: 'page-changed' } })

    expect(native.requestFill).toHaveBeenCalledWith(browser, askingOrigin, expect.anything())
    expect(writes(browser)).toEqual([])
  })

  it('fills the asking tab when it is still the active page', async () => {
    const browser = browserWithTabs({ id: askingTab, url: `${askingOrigin}/sign-in` })

    await expect(createCoordinator(browser).fillActivePage(undefined, asking)).resolves.toEqual({
      phase: { name: 'complete', usernameFilled: true, passwordFilled: true, matchKind: 'exact' },
    })
    expect(writes(browser)).toHaveLength(1)
  })
})
