import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Browser, ScriptFunctionInjection, ScriptInjectionDetails } from '../../src/platform/chrome'

const native = vi.hoisted(() => ({ requestFill: vi.fn() }))

vi.mock('../../src/background/native-connection', () => ({
  probeNativeHost: vi.fn(),
  requestFill: native.requestFill,
  requestIdentityFill: vi.fn(),
  requestCardFill: vi.fn(),
}))

import { createCoordinator, selectSameOriginSurface } from '../../src/background/coordinator'
import { createLastFillTracker } from '../../src/background/last-fill'
import { normalizeInspection } from '../../src/protocol/fill'

const pageOrigin = 'https://example.test'
const otherOrigin = 'https://other.example.test'

function readyLogin(origin: string) {
  return {
    ok: true as const,
    surface: { ok: true as const, origin },
    hasPasswordField: true,
    hasUsernameField: true,
  }
}

describe('selectSameOriginSurface', () => {
  it('prefers the top frame when it has a surface', () => {
    expect(selectSameOriginSurface([
      { frameId: 0, result: readyLogin(pageOrigin) },
      { frameId: 4, result: readyLogin(pageOrigin) },
    ], pageOrigin, normalizeInspection)).toEqual({ ok: true, frameId: 0, ready: readyLogin(pageOrigin) })
  })

  it('selects one same-origin child frame when the top frame has no fields', () => {
    expect(selectSameOriginSurface([
      { frameId: 0, result: { ok: false, code: 'no-fields' } },
      { frameId: 4, result: readyLogin(pageOrigin) },
    ], pageOrigin, normalizeInspection)).toEqual({ ok: true, frameId: 4, ready: readyLogin(pageOrigin) })
  })

  it('ignores a cross-origin child frame', () => {
    expect(selectSameOriginSurface([
      { frameId: 0, result: { ok: false, code: 'no-fields' } },
      { frameId: 4, result: readyLogin(otherOrigin) },
    ], pageOrigin, normalizeInspection)).toEqual({ ok: false, code: 'no-fields' })
  })

  it('fails closed when more than one same-origin child frame has a surface', () => {
    expect(selectSameOriginSurface([
      { frameId: 0, result: { ok: false, code: 'no-fields' } },
      { frameId: 4, result: readyLogin(pageOrigin) },
      { frameId: 9, result: readyLogin(pageOrigin) },
    ], pageOrigin, normalizeInspection)).toEqual({ ok: false, code: 'multiple-matches' })
  })

  it('refuses when the top frame reports a different origin', () => {
    expect(selectSameOriginSurface([
      { frameId: 0, result: readyLogin(otherOrigin) },
      { frameId: 4, result: readyLogin(pageOrigin) },
    ], pageOrigin, normalizeInspection)).toEqual({ ok: false, code: 'origin-mismatch' })
  })

  it('drops results without a browser-provided frame id', () => {
    expect(selectSameOriginSurface([
      { result: readyLogin(pageOrigin) },
    ], pageOrigin, normalizeInspection)).toEqual({ ok: false, code: 'no-fields' })
  })
})

function browserForLoginPage(onClear?: () => void): Browser {
  return {
    runtime: {
      getManifest: () => ({ version: '0.1.0' }),
      getURL: (path) => path,
      connectNative: vi.fn(),
    },
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 3, url: `${pageOrigin}/login` }]),
    },
    scripting: {
      executeScript: vi.fn(async (details: ScriptInjectionDetails<unknown>) => {
        if ('files' in details) return []
        if (details.func.name === 'invokeBridgeInspection') {
          return [{ frameId: 0, result: { ok: true, surface: { ok: true, origin: pageOrigin }, hasPasswordField: true, hasUsernameField: true } }]
        }
        const phase = details.args?.[4]
        if (phase === 'clear') onClear?.()
        if (phase === 'prepare') return [{ result: { ok: true, usernameFilled: true, passwordFilled: true } }]
        if (phase === 'fill') return [{ result: { ok: true, usernameFilled: true, passwordFilled: true } }]
        return [{ result: { ok: true, usernameFilled: false, passwordFilled: false } }]
      }) as unknown as Browser['scripting']['executeScript'],
    },
  }
}

beforeEach(() => {
  native.requestFill.mockReset()
  native.requestFill.mockResolvedValue({
    ok: true,
    credential: { username: 'jamie', password: 'hunter2' },
    matchKind: 'exact',
  })
})

describe('login coordinator', () => {
  it('forgets a previous success on the bound tab when a retry is declined', async () => {
    const browser = browserForLoginPage()
    const lastFill = createLastFillTracker()
    const coordinator = createCoordinator(browser, lastFill)
    lastFill.record(4, { usernameFilled: true, passwordFilled: false, matchKind: 'site' })
    await coordinator.fillActivePage()
    expect(lastFill.lookup(3)?.matchKind).toBe('exact')
    native.requestFill.mockImplementationOnce(async () => {
      expect(lastFill.lookup(3)).toBeUndefined()
      browser.tabs.query = vi.fn().mockResolvedValue([{ id: 4, url: otherOrigin }])
      return { ok: false, code: 'approval-declined' }
    })
    expect((await coordinator.fillActivePage()).phase).toMatchObject({ code: 'approval-declined' })
    expect(lastFill.lookup(3)).toBeUndefined()
    expect(lastFill.lookup(4)?.matchKind).toBe('site')
  })

  it('does not restore a cleared summary when the tab navigates during cleanup', async () => {
    const onClear = vi.fn(() => coordinator.cancelActive(3))
    const browser = browserForLoginPage(onClear)
    const lastFill = createLastFillTracker()
    const coordinator = createCoordinator(browser, lastFill)
    expect((await coordinator.fillActivePage()).phase.name).toBe('complete')
    expect(onClear).toHaveBeenCalledOnce()
    expect(lastFill.lookup(3)).toBeUndefined()
  })

  it('fills the active page and reports success', async () => {
    const browser = browserForLoginPage()
    const coordinator = createCoordinator(browser)

    const result = await coordinator.fillActivePage()

    expect(result.phase).toEqual({
      name: 'complete',
      usernameFilled: true,
      passwordFilled: true,
      matchKind: 'exact',
    })
    expect(native.requestFill).toHaveBeenCalledWith(
      browser,
      pageOrigin,
      expect.objectContaining({ signal: expect.any(AbortSignal), fields: 'both' }),
    )
  })

  it('keeps the matched rule the desktop reported', async () => {
    native.requestFill.mockResolvedValue({
      ok: true,
      credential: { username: 'jamie', password: 'hunter2' },
      matchKind: 'wwwAlias',
    })
    const coordinator = createCoordinator(browserForLoginPage())

    const result = await coordinator.fillActivePage()

    expect(result.phase).toEqual({
      name: 'complete',
      usernameFilled: true,
      passwordFilled: true,
      matchKind: 'wwwAlias',
    })
  })

  it('reports a lookalike warning without writing a credential', async () => {
    native.requestFill.mockResolvedValue({
      ok: false,
      code: 'lookalike-domain',
      lookalike: 'apple.example',
    })
    const browser = browserForLoginPage()
    const coordinator = createCoordinator(browser)

    await expect(coordinator.fillActivePage()).resolves.toEqual({
      phase: { name: 'failed', code: 'lookalike-domain', lookalike: 'apple.example' },
    })
    const writes = bridgeFillCalls(browser)
    expect(writes.some((details) => details.args?.[4] === 'fill')).toBe(false)
    for (const details of writes) {
      expect(['prepare', 'clear']).toContain(details.args?.[4])
    }
  })

  it('cancels the fill when the caller aborts while awaiting desktop approval', async () => {
    const browser = browserForLoginPage()
    const coordinator = createCoordinator(browser)
    const controller = new AbortController()
    native.requestFill.mockImplementation(
      (_browser: Browser, _origin: string, options: { signal?: AbortSignal }) =>
        new Promise((resolve) => {
          options.signal?.addEventListener('abort', () => resolve({ ok: false, code: 'cancelled' }), { once: true })
        }),
    )

    const pending = coordinator.fillActivePage(controller.signal)
    controller.abort()
    const result = await pending

    expect(result.phase).toEqual({ name: 'failed', code: 'cancelled' })
  })

  it('fills one same-origin child frame and keeps every write bound to it', async () => {
    const browser = browserForFramedLogin([
      { frameId: 0, result: { ok: false, code: 'no-fields' } },
      { frameId: 4, result: readyLogin(pageOrigin) },
    ])
    const coordinator = createCoordinator(browser)

    await expect(coordinator.fillActivePage()).resolves.toEqual({
      phase: { name: 'complete', usernameFilled: true, passwordFilled: true, matchKind: 'exact' },
    })
    expect(native.requestFill).toHaveBeenCalledWith(
      browser,
      pageOrigin,
      expect.objectContaining({ signal: expect.any(AbortSignal), fields: 'both' }),
    )
    const writes = bridgeFillCalls(browser)
    expect(writes).toHaveLength(3)
    for (const details of writes) {
      expect(details.target).toEqual({ tabId: 3, frameIds: [4] })
      expect(details.args?.[1]).toBe(pageOrigin)
    }
  })

  it('does not fill a cross-origin child frame', async () => {
    const browser = browserForFramedLogin([
      { frameId: 0, result: { ok: false, code: 'no-fields' } },
      { frameId: 4, result: readyLogin(otherOrigin) },
    ])
    const coordinator = createCoordinator(browser)

    await expect(coordinator.fillActivePage()).resolves.toEqual({ phase: { name: 'failed', code: 'no-fields' } })
    expect(native.requestFill).not.toHaveBeenCalled()
    expect(bridgeFillCalls(browser)).toHaveLength(0)
  })

  it('fails closed when two same-origin child frames have a surface', async () => {
    const browser = browserForFramedLogin([
      { frameId: 0, result: { ok: false, code: 'no-fields' } },
      { frameId: 4, result: readyLogin(pageOrigin) },
      { frameId: 9, result: readyLogin(pageOrigin) },
    ])
    const coordinator = createCoordinator(browser)

    await expect(coordinator.fillActivePage()).resolves.toEqual({ phase: { name: 'failed', code: 'multiple-matches' } })
    expect(native.requestFill).not.toHaveBeenCalled()
    expect(bridgeFillCalls(browser)).toHaveLength(0)
  })
})

function browserForFramedLogin(inspections: Array<{ frameId: number; result: unknown }>): Browser {
  return {
    runtime: {
      getManifest: () => ({ version: '0.1.0' }),
      getURL: (path) => path,
      connectNative: vi.fn(),
    },
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 3, url: `${pageOrigin}/login` }]),
    },
    scripting: {
      executeScript: vi.fn(async (details: ScriptInjectionDetails<unknown>) => {
        if ('files' in details) return []
        if (details.func.name === 'invokeBridgeInspection') return inspections
        return [{ result: { ok: true, usernameFilled: true, passwordFilled: true } }]
      }) as unknown as Browser['scripting']['executeScript'],
    },
  }
}

function bridgeFillCalls(browser: Browser): ScriptFunctionInjection<unknown>[] {
  return (browser.scripting.executeScript as ReturnType<typeof vi.fn>).mock.calls
    .map(([details]) => details as ScriptInjectionDetails<unknown>)
    .filter((details): details is ScriptFunctionInjection<unknown> => !('files' in details) && details.func.name === 'invokeBridgeFill')
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

describe('login inspection and approval failures', () => {
  const empty = { ok: false, code: 'no-fields' }
  const ambiguous = { ok: false, code: 'multiple-matches' }

  it('accepts only the two exact failure shapes from the login inspection', () => {
    expect(normalizeInspection(ambiguous)).toEqual(ambiguous)
    expect(normalizeInspection(empty)).toEqual(empty)
    for (const raw of [{ ...ambiguous, extra: true }, { ...empty, extra: true }, { ok: false, code: 'approval-declined' }]) {
      expect(normalizeInspection(raw)).toEqual({ ok: false, code: 'invalid-inspection' })
    }
  })

  it.each([ambiguous, { ...readyLogin(pageOrigin), hasUsernameField: false, hasPasswordField: false }])(
    'uses the only usable frame despite a top frame with %o', async result => {
      const browser = browserForFramedLogin([
        { frameId: 0, result },
        { frameId: 1, result: readyLogin(otherOrigin) },
        { frameId: 2, result: readyLogin(pageOrigin) },
        { frameId: 3, result: empty },
      ])
      const coordinator = createCoordinator(browser)
      expect((await coordinator.fillActivePage()).phase.name).toBe('complete')
      expect(bridgeFillCalls(browser).map(call => call.target.frameIds)).toEqual([[2], [2], [2]])
      expect(native.requestFill).toHaveBeenCalledOnce()
    },
  )

  it.each([0, 3])('reports ambiguity in frame %i without asking for approval', async frameId => {
    const browser = browserForFramedLogin([{ frameId, result: ambiguous }, { frameId: 4, result: empty }])
    expect((await createCoordinator(browser).fillActivePage()).phase).toMatchObject({ code: 'multiple-matches' })
    expect(native.requestFill).not.toHaveBeenCalled()
  })

  it('looks again for a late frame before asking for approval once', async () => {
    vi.useFakeTimers()
    try {
      const frames = [{ frameId: 0, result: empty as unknown }]
      const browser = browserForFramedLogin(frames)
      const pending = createCoordinator(browser).fillActivePage()
      await vi.advanceTimersByTimeAsync(50)
      frames.push({ frameId: 8, result: readyLogin(pageOrigin) })
      await vi.advanceTimersByTimeAsync(800)
      expect((await pending).phase.name).toBe('complete')
      expect(native.requestFill).toHaveBeenCalledOnce()
      expect(bridgeFillCalls(browser).map(call => call.target.frameIds)).toEqual([[8], [8], [8]])
    } finally { vi.useRealTimers() }
  })

  it('stops a timed out check before preparation even when the answer comes later', async () => {
    vi.useFakeTimers()
    try {
      const browser = browserForLoginPage()
      const late = deferred<never[]>()
      vi.mocked(browser.scripting.executeScript).mockReturnValueOnce(late.promise)
      const coordinator = createCoordinator(browser)
      const done = vi.fn()
      void coordinator.fillActivePage().then(done)
      await vi.advanceTimersByTimeAsync(4000)
      expect(done).toHaveBeenCalledWith({ phase: { name: 'failed', code: 'page-check-failed' } })
      late.resolve([])
      await vi.advanceTimersByTimeAsync(1)
      expect(native.requestFill).not.toHaveBeenCalled()
      expect(bridgeFillCalls(browser)).toHaveLength(0)
    } finally { vi.useRealTimers() }
  })

  it('leaves the first approval intact while declining another click', async () => {
    const browser = browserForLoginPage()
    const coordinator = createCoordinator(browser)
    const started = deferred<void>()
    const release = deferred<void>()
    native.requestFill.mockImplementationOnce(async () => {
      started.resolve()
      await release.promise
      return { ok: false, code: 'approval-declined' }
    })
    const pending = coordinator.fillActivePage()
    await started.promise
    const waiting = coordinator.state()
    expect((await coordinator.fillActivePage()).phase).toMatchObject({ code: 'fill-in-progress' })
    expect(coordinator.state()).toBe(waiting)
    release.resolve()
    expect((await pending).phase).toMatchObject({ code: 'approval-declined' })
    expect(native.requestFill).toHaveBeenCalledOnce()
  })

  it('checks for navigation during the last tab query before sending credentials', async () => {
    const browser = browserForLoginPage()
    const coordinator = createCoordinator(browser)
    const tab = { id: 3, url: pageOrigin } as chrome.tabs.Tab
    vi.mocked(browser.tabs.query).mockResolvedValueOnce([tab]).mockImplementationOnce(async () => {
      coordinator.cancelActive(3, 'page-changed')
      return [tab]
    })
    expect((await coordinator.fillActivePage()).phase).toMatchObject({ code: 'page-changed' })
    expect(bridgeFillCalls(browser).map(call => call.args?.[4])).toEqual(['prepare', 'clear'])
  })

  it('reports a page change when navigation interrupts desktop approval', async () => {
    const browser = browserForLoginPage()
    const coordinator = createCoordinator(browser)
    native.requestFill.mockImplementationOnce(async () => {
      coordinator.cancelActive(3, 'page-changed')
      return { ok: false, code: 'cancelled' }
    })
    expect((await coordinator.fillActivePage()).phase).toMatchObject({ code: 'page-changed' })
    expect(bridgeFillCalls(browser).map(call => call.args?.[4])).toEqual(['prepare', 'clear'])
  })

  it('does not describe a failed desktop call as a browser restriction', async () => {
    native.requestFill.mockRejectedValueOnce(new Error('interrupted'))
    expect((await createCoordinator(browserForLoginPage()).fillActivePage()).phase).toMatchObject({ code: 'fill-failed' })
  })

  it.each(['prepare', 'fill'])('reports a covered field during %s', async phase => {
    const browser = browserForLoginPage()
    const execute = browser.scripting.executeScript
    browser.scripting.executeScript = vi.fn(async (details: ScriptInjectionDetails<unknown>) => {
      if (!('files' in details) && details.args?.[4] === phase) {
        return [{ result: { ok: false, code: 'field-covered' } }]
      }
      return execute(details)
    }) as Browser['scripting']['executeScript']
    expect((await createCoordinator(browser).fillActivePage()).phase).toMatchObject({ code: 'field-covered' })
    expect(native.requestFill).toHaveBeenCalledTimes(phase === 'prepare' ? 0 : 1)
  })

  it.each(['prepare', 'fill'])('does not count zero fields at %s as a successful login', async phase => {
    const browser = browserForLoginPage()
    const execute = browser.scripting.executeScript
    browser.scripting.executeScript = vi.fn(async (details: ScriptInjectionDetails<unknown>) => {
      if (!('files' in details) && details.args?.[4] === phase) {
        return [{ result: { ok: true, usernameFilled: false, passwordFilled: false } }]
      }
      return execute(details)
    }) as Browser['scripting']['executeScript']
    expect((await createCoordinator(browser).fillActivePage()).phase).toMatchObject({ code: 'no-fields' })
    expect(native.requestFill).toHaveBeenCalledTimes(phase === 'prepare' ? 0 : 1)
  })
})

it('drops the issued credential if approval arrives during navigation', async () => {
  const browser = browserForLoginPage()
  const coordinator = createCoordinator(browser)
  const credential = { username: 'mira', password: 'fictional' }
  native.requestFill.mockImplementationOnce(async () => {
    coordinator.cancelActive(3, 'page-changed')
    return { ok: true, credential, matchKind: 'exact' }
  })
  expect((await coordinator.fillActivePage()).phase).toMatchObject({ code: 'page-changed' })
  expect(credential).toEqual({ username: '', password: '' })
  expect(bridgeFillCalls(browser).map(call => call.args?.[4])).toEqual(['prepare', 'clear'])
})

it('does not inspect a foreign frame even when its only reply would be ambiguity', async () => {
  const browser = browserForLoginPage()
  await createCoordinator(browser).inspectActivePage()
  const inspection = vi.mocked(browser.scripting.executeScript).mock.calls[1][0]
  if ('files' in inspection) throw new Error('Expected the login inspection')
  const inspect = vi.fn().mockReturnValue({ ok: false, code: 'multiple-matches' })
  vi.stubGlobal('sesameInspectLoginSurface', inspect)
  vi.stubGlobal('window', { top: {} })
  vi.stubGlobal('location', { origin: otherOrigin })
  try {
    expect(inspection.func(...inspection.args!)).toEqual({ ok: false, code: 'no-fields' })
    expect(inspect).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals() }
})

it.each(['registration', 'password-change'])('does not count a child %s as a usable login', async purpose => {
  const browser = browserForLoginPage()
  await createCoordinator(browser).inspectActivePage()
  const inspection = vi.mocked(browser.scripting.executeScript).mock.calls[1][0]
  if ('files' in inspection) throw new Error('Expected the login inspection')
  vi.stubGlobal('sesameInspectLoginSurface', () => readyLogin(pageOrigin))
  vi.stubGlobal('sesameInspectPasswordSurface', () => purpose)
  vi.stubGlobal('window', { top: {} })
  vi.stubGlobal('location', { origin: pageOrigin })
  try {
    expect(inspection.func(...inspection.args!)).toEqual({ ok: false, code: 'no-fields' })
  } finally { vi.unstubAllGlobals() }
})
