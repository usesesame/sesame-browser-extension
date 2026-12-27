import { probeNativeHost, requestCardFill, requestChange, requestCreate, requestFill, requestIdentityFill, requestPending, requestTotpCode } from './native-connection'
import type { LastFillTracker } from './last-fill'
import { transition, initialFillState, type FillContext } from './fill-state'
import {
  normalizeFillOutcome,
  normalizeIdentityFillOutcome,
  normalizeIdentityInspection,
  normalizeInspection,
  redactCredential,
  redactIdentity,
  type Credential,
  type FillOutcome,
  type IdentityFillOutcome,
  type IdentityPageInspection,
  type PageInspection,
} from '../protocol/fill'
import { makeDiagnostic, userMessage } from '../protocol/diagnostics'
import type { Browser, ScriptTarget } from '../platform/chrome'
import { isRecord } from '../shared/values'
import { normalizePasswordChangeOutcome, type PasswordChangeOutcome } from '../content/password-change'
import { normalizeRegistrationOutcome, type RegistrationOutcome } from '../content/registration'
import {
  normalizeOneTimeCodeFillOutcome,
  normalizeOneTimeCodeInspection,
  type OneTimeCodeFillOutcome,
  type OneTimeCodeInspection,
  type OneTimeCodeKind,
} from '../content/one-time-code'
import { isSameActivePage, tabFillContext, type ExpectedPage, type PageTab } from './tab-context'
import {
  CARD_FIELD_KEYS,
  fitPasswordStyle,
  redactCard,
  type CardFieldKey,
  type CardFields,
  type FillFields,
  type FillMatchKind,
  type IdentityFieldKey,
  type IdentityFields,
  type PasswordStyle,
} from '../protocol/native'

export interface Coordinator {
  state(): FillContext
  checkConnection(): Promise<ConnectionState>
  inspectActivePage(): Promise<PageCheckResult>
  inspectActivePageSurfaces(options: { cards: boolean; checkTimeoutMs?: number }): Promise<PageSurfacesResult>
  fillActivePage(signal?: AbortSignal, expectedPage?: ExpectedPage): Promise<FillContext>
  changePasswordActivePage(style: PasswordStyle, signal?: AbortSignal): Promise<ChangePasswordResult>
  createPasswordActivePage(style: PasswordStyle, signal?: AbortSignal, expectedPage?: ExpectedPage): Promise<CreatePasswordResult>
  inspectIdentityActivePage(): Promise<IdentityPageCheckResult>
  fillIdentityActivePage(signal?: AbortSignal, expectedPage?: ExpectedPage): Promise<IdentityFillResult>
  inspectCardActivePage(): Promise<CardPageCheckResult>
  fillCardActivePage(signal?: AbortSignal, expectedPage?: ExpectedPage): Promise<CardFillResult>
  inspectOneTimeCodeActivePage(): Promise<OneTimeCodePageCheckResult>
  fillOneTimeCodeActivePage(signal?: AbortSignal, expectedPage?: ExpectedPage): Promise<OneTimeCodeFillResult>
  cancelActive(tabId?: number, reason?: 'page-changed'): void
}

export interface IdentityPageCheckResult {
  state: 'ready' | 'unavailable'
  code?: string
  fields?: IdentityFieldKey[]
}

export type IdentityFillResult =
  | { ok: true; filledFields: IdentityFieldKey[] }
  | { ok: false; code: string }

export type ChangePasswordResult =
  | { ok: true; tabId: number; origin: string; handle: string; currentFilled: number; newFilled: number }
  | { ok: false; code: string; lookalike?: string }

export type CreatePasswordResult =
  | { ok: true; tabId: number; origin: string; handle: string; fieldsFilled: number; usernameFilled: boolean; usernameAttached: boolean }
  | { ok: false; code: string }

export interface CardPageCheckResult {
  state: 'ready' | 'unavailable'
  code?: string
  fields?: CardFieldKey[]
  embedded?: boolean
}
export type CardFillResult = { ok: true; filledFields: CardFieldKey[] } | { ok: false; code: string }

export interface OneTimeCodePageCheckResult {
  state: 'ready' | 'unavailable'
  code?: string
  kind?: OneTimeCodeKind
}

export type OneTimeCodeFillResult =
  | { ok: true; remainingSeconds: number }
  | { ok: false; code: string }

interface CardFrameInspection {
  state: 'ready' | 'unavailable'
  code?: string
  fields?: CardFieldKey[]
  origin?: string
  frameId?: number
}

interface CardFrameTarget {
  origin: string
  frameIds: number[]
}

interface CardSurface {
  fields: CardFieldKey[]
  embedded: boolean
  targets: CardFrameTarget[]
}

export interface ConnectionState {
  state: 'checking' | 'unavailable' | 'desktop-offline' | 'desktop-locked' | 'ready'
  title: string
  message: string
  capabilities?: { desktopAvailable: boolean; locked?: boolean }
  diagnostic: ReturnType<typeof makeDiagnostic>
}

export interface PageCheckResult {
  state: 'ready' | 'unavailable'
  code?: string
  hasUsernameField?: boolean
  hasPasswordField?: boolean
}

export type PageSurfacesResult =
  | { state: 'restricted'; code: string }
  | {
      state: 'checked'
      purpose: unknown
      login: PageCheckResult
      identity: IdentityPageCheckResult
      card: CardPageCheckResult
      oneTimeCode: OneTimeCodePageCheckResult
    }

const PAGE_CHECK_TIMEOUT_MS = 4_000
const LOGIN_RECHECK_MS = 350
const CHECK_FAILED = { ok: false, code: 'page-check-failed' } as const
const PAGE_CHECK_FAILED = { state: 'unavailable', code: 'page-check-failed' } as const

interface ActiveOperation {
  controller: AbortController
  tabId?: number
}

interface FillOperation {
  signal: AbortSignal
  bindTab(tabId: number): void
  expectedPage?: ExpectedPage
}

export function createCoordinator(browser: Browser, lastFill?: LastFillTracker): Coordinator {
  let current: FillContext = initialFillState()
  const activeOperations = new Set<ActiveOperation>()

  function update(event: Parameters<typeof transition>[1]) {
    current = transition(current, event)
    return current
  }

  return {
    state: () => current,

    async checkConnection(): Promise<ConnectionState> {
      const result = await probeNativeHost(browser)
      const diagnostic = makeDiagnostic(
        result.ok ? 'connected' : result.code,
        result.ok ? result.latencyMs : undefined,
        result.attempts
      )

      if (!result.ok) {
        update({ type: 'failed', code: result.code })
        const [title, message] = userMessage(result.code)
        return { state: 'unavailable', title, message, diagnostic }
      }

      const { desktopAvailable, locked } = result.capabilities
      if (!desktopAvailable) {
        update({ type: 'connection-checked', ok: false, code: 'desktop-unavailable' })
        const [title, message] = userMessage('desktop-unavailable')
        return {
          state: 'desktop-offline',
          title,
          message,
          capabilities: result.capabilities,
          diagnostic,
        }
      }

      if (locked === true) {
        update({ type: 'connection-checked', ok: true, desktopAvailable: true, locked: true })
        const [title, message] = userMessage('vault-locked')
        return {
          state: 'desktop-locked',
          title,
          message,
          capabilities: result.capabilities,
          diagnostic,
        }
      }

      update({ type: 'connection-checked', ok: true, desktopAvailable, locked })
      return {
        state: 'ready',
        title: 'Connected',
        message: 'Sesame asks for approval in the desktop app for every fill.',
        capabilities: result.capabilities,
        diagnostic,
      }
    },

    async inspectActivePage(): Promise<PageCheckResult> {
      return withCheckTimeout<PageCheckResult>(async () => {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
        const page = topLevelPage(tab)
        if (!page.ok) return { state: 'unavailable', code: page.code }
        const inspected = await inspectLoginFrames({ ...page, browser, loading: tab.status === 'loading' })
        return loginCheckResult(inspected)
      }, PAGE_CHECK_TIMEOUT_MS, PAGE_CHECK_FAILED)
    },

    async inspectActivePageSurfaces({ cards, checkTimeoutMs = PAGE_CHECK_TIMEOUT_MS }): Promise<PageSurfacesResult> {
      const deadline = Date.now() + checkTimeoutMs
      const remainingMs = () => Math.max(0, deadline - Date.now())
      const unchecked = { state: 'checked', purpose: null, login: PAGE_CHECK_FAILED, identity: PAGE_CHECK_FAILED, card: PAGE_CHECK_FAILED, oneTimeCode: PAGE_CHECK_FAILED } as const
      const tabs = await withCheckTimeout(() => browser.tabs.query({ active: true, currentWindow: true }), remainingMs(), null)
      if (!tabs) return unchecked
      const page = topLevelPage(tabs[0])
      if (!page.ok) return { state: 'restricted', code: page.code }
      const target = { ...page, browser, loading: tabs[0]?.status === 'loading', bridgeReady: true }
      const bridge = await withCheckTimeout(() => installLoginBridge(target), remainingMs(), CHECK_FAILED)
      if (!bridge.ok) return bridge.code === 'page-restricted' ? { state: 'restricted', code: bridge.code } : unchecked
      const check = <T>(run: () => Promise<T>, failed: T) => withCheckTimeout(run, remainingMs(), failed)
      const [purpose, login, identity, card, oneTimeCode] = await Promise.all([
        check(async () => {
          const [injection] = await injectBridgeInspection(browser, { tabId: target.tabId }, 'sesameInspectPasswordSurface')
          return injection?.result
        }, null as unknown),
        check(() => inspectLoginFrames(target), CHECK_FAILED),
        check<IdentityPageCheckResult>(async () => {
          const inspected = await identitySurface().inspect(target)
          return inspected.ok ? { state: 'ready', fields: inspected.ready.fields } : { state: 'unavailable', code: inspected.code }
        }, PAGE_CHECK_FAILED),
        cards
          ? check<CardPageCheckResult>(async () => {
              const inspected = await cardSurface().inspect(target)
              return inspected.ok
                ? { state: 'ready', fields: inspected.ready.fields, embedded: inspected.ready.embedded }
                : { state: 'unavailable', code: inspected.code }
            }, PAGE_CHECK_FAILED)
          : Promise.resolve<CardPageCheckResult>({ state: 'unavailable', code: 'card-suggestions-disabled' }),
        check<OneTimeCodePageCheckResult>(async () => {
          const inspected = await oneTimeCodeSurface().inspect(target)
          return inspected.ok ? { state: 'ready', kind: inspected.ready.kind } : { state: 'unavailable', code: inspected.code }
        }, PAGE_CHECK_FAILED),
      ])
      return {
        state: 'checked',
        purpose: login.ok && login.frameId !== 0 ? 'login' : purpose,
        login: loginCheckResult(login),
        identity, card, oneTimeCode,
      }
    },

    async fillActivePage(externalSignal, expectedPage): Promise<FillContext> {
      return withFillGuard(activeOperations, externalSignal, {
        cancelled: () => update({ type: 'cancelled', code: 'cancelled' }),
        busy: (): FillContext => ({ phase: { name: 'failed', code: 'fill-in-progress' } }),
        failed: (aborted) => update({ type: 'failed', code: aborted ? 'cancelled' : 'fill-failed' }),
      }, (operation) => runFill(browser, { ...operation, expectedPage }, update, lastFill))
    },

    async changePasswordActivePage(style, externalSignal): Promise<ChangePasswordResult> {
      return withFillGuard<ChangePasswordResult>(activeOperations, externalSignal, {
        cancelled: () => ({ ok: false, code: 'cancelled' }),
        busy: () => ({ ok: false, code: 'fill-in-progress' }),
        failed: (aborted) => ({ ok: false, code: aborted ? 'cancelled' : 'fill-failed' }),
      }, async (operation) => {
        const change = passwordChangeSurface(style)
        const result = await runSurfaceFill(browser, operation, change.fill)
        const issued = change.issued()
        if (issued) await reportFill(browser, issued, result.ok)
        if (!result.ok) return result
        if (!issued) return { ok: false, code: 'invalid-response' }
        return {
          ok: true,
          tabId: issued.tabId,
          origin: issued.origin,
          handle: issued.handle,
          currentFilled: result.outcome.currentFilled,
          newFilled: result.outcome.newFilled,
        }
      })
    },

    async createPasswordActivePage(style, externalSignal, expectedPage): Promise<CreatePasswordResult> {
      return withFillGuard<CreatePasswordResult>(activeOperations, externalSignal, {
        cancelled: () => ({ ok: false, code: 'cancelled' }),
        busy: () => ({ ok: false, code: 'fill-in-progress' }),
        failed: (aborted) => ({ ok: false, code: aborted ? 'cancelled' : 'fill-failed' }),
      }, async (operation) => {
        const create = registrationSurface(style)
        const result = await runSurfaceFill(browser, { ...operation, expectedPage }, create.fill)
        const issued = create.issued()
        if (issued) await reportFill(browser, issued, result.ok)
        if (!result.ok) return { ok: false, code: result.code }
        if (!issued) return { ok: false, code: 'invalid-response' }
        return {
          ok: true,
          tabId: issued.tabId,
          origin: issued.origin,
          handle: issued.handle,
          fieldsFilled: result.outcome.fieldsFilled,
          usernameFilled: result.outcome.usernameFilled === true,
          usernameAttached: issued.usernameAttached,
        }
      })
    },

    async inspectIdentityActivePage(): Promise<IdentityPageCheckResult> {
      try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
        const page = topLevelPage(tab)
        if (!page.ok) return { state: 'unavailable', code: page.code }
        const inspected = await identitySurface().inspect({ browser, tabId: page.tabId, origin: page.origin })
        if (!inspected.ok) return { state: 'unavailable', code: inspected.code }
        return { state: 'ready', fields: inspected.ready.fields }
      } catch {
        return { state: 'unavailable', code: 'page-restricted' }
      }
    },

    async fillIdentityActivePage(externalSignal, expectedPage): Promise<IdentityFillResult> {
      return withFillGuard(activeOperations, externalSignal, {
        cancelled: () => ({ ok: false, code: 'cancelled' }),
        busy: () => ({ ok: false, code: 'fill-in-progress' }),
        failed: (aborted) => ({ ok: false, code: aborted ? 'cancelled' : 'fill-failed' }),
      }, (operation) => runIdentityFill(browser, { ...operation, expectedPage }))
    },

    async inspectCardActivePage(): Promise<CardPageCheckResult> {
      try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
        const page = httpOnlyPage(tab)
        if (!page.ok) return { state: 'unavailable', code: page.code }
        const inspected = await cardSurface().inspect({ browser, tabId: page.tabId, origin: page.origin })
        return inspected.ok
          ? { state: 'ready', fields: inspected.ready.fields, embedded: inspected.ready.embedded }
          : { state: 'unavailable', code: inspected.code }
      } catch { return { state: 'unavailable', code: 'page-restricted' } }
    },

    async fillCardActivePage(externalSignal, expectedPage): Promise<CardFillResult> {
      return withFillGuard(activeOperations, externalSignal, {
        cancelled: () => ({ ok: false, code: 'cancelled' }),
        busy: () => ({ ok: false, code: 'fill-in-progress' }),
        failed: (aborted) => ({ ok: false, code: aborted ? 'cancelled' : 'fill-failed' }),
      }, (operation) => runCardFill(browser, { ...operation, expectedPage }))
    },

    async inspectOneTimeCodeActivePage(): Promise<OneTimeCodePageCheckResult> {
      try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
        const page = topLevelPage(tab)
        if (!page.ok) return { state: 'unavailable', code: page.code }
        const inspected = await oneTimeCodeSurface().inspect({ browser, tabId: page.tabId, origin: page.origin })
        if (!inspected.ok) return { state: 'unavailable', code: inspected.code }
        return { state: 'ready', kind: inspected.ready.kind }
      } catch {
        return { state: 'unavailable', code: 'page-restricted' }
      }
    },

    async fillOneTimeCodeActivePage(externalSignal, expectedPage): Promise<OneTimeCodeFillResult> {
      return withFillGuard<OneTimeCodeFillResult>(activeOperations, externalSignal, {
        cancelled: () => ({ ok: false, code: 'cancelled' }),
        busy: () => ({ ok: false, code: 'fill-in-progress' }),
        failed: (aborted) => ({ ok: false, code: aborted ? 'cancelled' : 'fill-failed' }),
      }, async (operation) => {
        const result = await runSurfaceFill(browser, { ...operation, expectedPage }, oneTimeCodeSurface())
        return result.ok
          ? { ok: true, remainingSeconds: result.approved.remainingSeconds }
          : { ok: false, code: result.code }
      })
    },

    cancelActive(tabId, reason) {
      for (const operation of [...activeOperations]) {
        if (tabId === undefined || operation.tabId === tabId) operation.controller.abort(reason)
      }
    },
  }
}

// Owns the concurrency guard and the abort wiring for every fill entry point,
// so a surface cannot ship without both, the way the card path once did.
async function withFillGuard<T>(
  activeOperations: Set<ActiveOperation>,
  externalSignal: AbortSignal | undefined,
  outcomes: {
    cancelled: () => T
    busy: () => T
    failed: (aborted: boolean) => T
  },
  run: (operation: FillOperation) => Promise<T>
): Promise<T> {
  if (externalSignal?.aborted) return outcomes.cancelled()
  if (activeOperations.size > 0) return outcomes.busy()

  const controller = new AbortController()
  const active: ActiveOperation = { controller }
  activeOperations.add(active)
  externalSignal?.addEventListener('abort', () => controller.abort(), { once: true })

  try {
    return await run({ signal: controller.signal, bindTab: (tabId) => { active.tabId = tabId } })
  } catch {
    return outcomes.failed(controller.signal.aborted)
  } finally {
    activeOperations.delete(active)
  }
}

type PageResolution = Extract<ReturnType<typeof tabFillContext>, { ok: true }> | { ok: false; code: string }

interface SurfaceContext {
  browser: Browser
  tabId: number
  origin: string
  token: string
}

type InspectTarget = Pick<SurfaceContext, 'browser' | 'tabId' | 'origin'> & {
  bridgeReady?: boolean
  loading?: boolean
  windowId?: number
  signal?: AbortSignal
}

type Inspected<Ready> = { ok: true; ready: Ready } | { ok: false; code: string }

interface FillSurface<Ready extends object, ApprovalInput, Approved, Outcome extends { ok: boolean }> {
  resolvePage: (tab?: PageTab) => PageResolution
  inspect: (ctx: InspectTarget) => Promise<Inspected<Ready>>
  prepare: (ctx: SurfaceContext, ready: Ready) => Promise<{ ok: true; approvalInput: ApprovalInput } | { ok: false; code: string }>
  requestApproval: (
    browser: Browser,
    origin: string,
    input: ApprovalInput,
    signal: AbortSignal
  ) => Promise<{ ok: true; approved: Approved } | { ok: false; code: string; lookalike?: string }>
  fill: (ctx: SurfaceContext, approved: Approved) => Promise<Outcome>
  cleanup: (ctx: SurfaceContext) => Promise<void>
  events?: {
    inspectionStarted?: () => void
    inspectionCompleted?: (ready: Ready, documentToken: string) => void
    approvalReceived?: (approved: Approved) => void
  }
}

function topLevelPage(tab?: PageTab): PageResolution {
  return tabFillContext(tab)
}

function httpOnlyPage(tab?: PageTab): PageResolution {
  const page = tabFillContext(tab)
  if (page.ok) return page
  const insecure = typeof tab?.url === 'string' && tab.url.startsWith('http:')
  return insecure ? { ok: false, code: 'insecure-page' } : page
}

async function runSurfaceFill<
  Ready extends object,
  ApprovalInput,
  Approved,
  Outcome extends { ok: boolean }
>(
  browser: Browser,
  operation: FillOperation,
  surface: FillSurface<Ready, ApprovalInput, Approved, Outcome>
): Promise<{ ok: true; outcome: Extract<Outcome, { ok: true }>; approved: Approved } | { ok: false; code: string; lookalike?: string }> {
  const deadline = Date.now() + PAGE_CHECK_TIMEOUT_MS
  const remainingMs = () => Math.max(0, deadline - Date.now())
  const tabs = await withCheckTimeout(() => browser.tabs.query({ active: true, currentWindow: true }), remainingMs(), null)
  if (!tabs) return CHECK_FAILED
  const [tab] = tabs
  const resolved = surface.resolvePage(tab)
  if (!resolved.ok) return { ok: false, code: resolved.code }
  const expected = operation.expectedPage
  if (expected && (resolved.tabId !== expected.tabId || resolved.origin !== expected.origin)) {
    return { ok: false, code: 'page-changed' }
  }

  const { signal } = operation
  operation.bindTab(resolved.tabId)
  const ctx: SurfaceContext = { browser, tabId: resolved.tabId, origin: resolved.origin, token: crypto.randomUUID() }
  surface.events?.inspectionStarted?.()

  try {
    const inspected = await withCheckTimeout<Inspected<Ready>>(
      () => surface.inspect({ ...ctx, windowId: resolved.windowId, loading: tab.status === 'loading', signal }),
      remainingMs(), CHECK_FAILED,
    )
    if (signal.aborted) return interrupted(signal)
    if (!inspected.ok) return inspected
    const ready = inspected.ready

    const prep = await withCheckTimeout(() => surface.prepare(ctx, ready), remainingMs(), CHECK_FAILED)
    if (signal.aborted) return interrupted(signal)
    if (!prep.ok) return prep

    surface.events?.inspectionCompleted?.(ready, ctx.token)

    const approval = await surface.requestApproval(browser, ctx.origin, prep.approvalInput, signal)
    if (signal.aborted) return interrupted(signal)
    if (!approval.ok) return approval

    surface.events?.approvalReceived?.(approval.approved)

    const currentTabs = await withCheckTimeout(() => browser.tabs.query({ active: true, currentWindow: true }), PAGE_CHECK_TIMEOUT_MS, null)
    if (signal.aborted) return interrupted(signal)
    if (!currentTabs) return CHECK_FAILED
    if (!isSameActivePage(resolved, currentTabs[0])) return { ok: false, code: 'page-changed' }

    const outcome = await surface.fill(ctx, approval.approved)
    return outcome.ok
      ? { ok: true, outcome: outcome as Extract<Outcome, { ok: true }>, approved: approval.approved }
      : { ok: false, code: (outcome as unknown as { code: string }).code }
  } catch {
    return signal.aborted ? interrupted(signal) : { ok: false, code: 'fill-failed' }
  } finally {
    await withCheckTimeout(() => surface.cleanup(ctx), PAGE_CHECK_TIMEOUT_MS, undefined)
  }
}

function interrupted(signal: AbortSignal) {
  return { ok: false, code: signal.reason === 'page-changed' ? 'page-changed' : 'cancelled' } as const
}

type ReadyLoginInspection = Extract<PageInspection, { ok: true }>
type ReadyIdentityInspection = Extract<IdentityPageInspection, { ok: true }>
type ReadyPasswordChange = { origin: string }

export interface FrameInjection {
  frameId?: number
  result?: unknown
}

export function selectSameOriginSurface<Ready extends { ok: true; surface: { origin: string } }>(
  injections: readonly FrameInjection[],
  expectedOrigin: string,
  normalize: (raw: unknown) => Ready | { ok: false; code: string },
): { ok: true; frameId: number; ready: Ready } | { ok: false; code: string } {
  let top: { frameId: number; ready: Ready } | undefined
  let topFailure: string | undefined
  let ambiguousLogin = false
  const sameOriginChildren: Array<{ frameId: number; ready: Ready }> = []

  for (const injection of injections) {
    const frameId = injection.frameId
    if (typeof frameId !== 'number' || !Number.isInteger(frameId) || frameId < 0) continue
    const normalized = normalize(injection.result)
    if (!normalized.ok) {
      if (normalize === normalizeInspection && normalized.code === 'multiple-matches') ambiguousLogin = true
      else if (frameId === 0 && normalized.code !== 'no-fields') topFailure ??= normalized.code
      continue
    }
    if (normalized.surface.origin !== expectedOrigin) {
      if (frameId === 0) topFailure ??= 'origin-mismatch'
      continue
    }
    if ('hasUsernameField' in normalized && !normalized.hasUsernameField && 'hasPasswordField' in normalized && !normalized.hasPasswordField) continue
    if (frameId === 0) top = { frameId, ready: normalized }
    else sameOriginChildren.push({ frameId, ready: normalized })
  }

  if (topFailure) return { ok: false, code: topFailure }
  if (top) return { ok: true, frameId: top.frameId, ready: top.ready }
  if (sameOriginChildren.length > 1) return { ok: false, code: 'multiple-matches' }
  const child = sameOriginChildren[0]
  return child ? { ok: true, frameId: child.frameId, ready: child.ready } : { ok: false, code: ambiguousLogin ? 'multiple-matches' : 'no-fields' }
}

function loginCheckResult(inspection: Inspected<ReadyLoginInspection>): PageCheckResult {
  if (inspection.ok) {
    const { hasUsernameField, hasPasswordField } = inspection.ready
    return { state: 'ready', hasUsernameField, hasPasswordField }
  }
  if (inspection.code === 'invalid-inspection' || inspection.code === 'page-changed') return PAGE_CHECK_FAILED
  return { state: 'unavailable', code: inspection.code }
}

async function stillOnPage(target: InspectTarget): Promise<boolean> {
  await new Promise(resolve => setTimeout(resolve, LOGIN_RECHECK_MS))
  if (target.signal?.aborted) return false
  const [tab] = await target.browser.tabs.query({ active: true, currentWindow: true })
  return !target.signal?.aborted && isSameActivePage({ ...target, ok: true }, tab)
}

async function installLoginBridge(target: InspectTarget): Promise<{ ok: true } | { ok: false; code: string }> {
  try {
    await installContentBridge(target.browser, target.tabId, true)
  } catch {
    if (!target.loading) return { ok: false, code: 'page-restricted' } as const
    if (!await stillOnPage(target)) return { ok: false, code: 'page-changed' } as const
    await installContentBridge(target.browser, target.tabId, true)
  }
  return { ok: true } as const
}

async function inspectLoginFrames(target: InspectTarget) {
  const { browser, tabId, origin } = target
  if (!target.bridgeReady) {
    const bridge = await installLoginBridge(target)
    if (!bridge.ok) return bridge
  }
  const inspect = async () => {
    const injections = await injectBridgeInspection(browser, { tabId, allFrames: true }, 'sesameInspectLoginSurface', origin)
    if (!injections.length) return CHECK_FAILED
    return selectSameOriginSurface(injections, origin, normalizeInspection)
  }
  const first = await inspect()
  if (first.ok || first.code !== 'no-fields') return first
  if (!await stillOnPage(target)) return { ok: false, code: 'page-changed' } as const
  await installContentBridge(browser, tabId, true)
  return inspect()
}

function loginSurface(
  update?: (event: Parameters<typeof transition>[1]) => FillContext
): FillSurface<ReadyLoginInspection, FillFields, { credential: Credential; matchKind: FillMatchKind }, FillOutcome> {
  let prepared = false
  let credential: Credential | undefined
  let frameId = 0
  return {
    resolvePage: topLevelPage,
    async inspect(target) {
      const selected = await inspectLoginFrames(target)
      if (!selected.ok) return selected
      frameId = selected.frameId
      return { ok: true, ready: selected.ready }
    },
    async prepare(ctx) {
      const [preparation] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillLoginSurface', ctx.origin, ctx.token, null, 'prepare')
      const prep = normalizeFillOutcome(preparation?.result)
      if (!prep.ok) return prep
      prepared = true
      if (!prep.usernameFilled && !prep.passwordFilled) return { ok: false, code: 'no-fields' }
      const approvalInput: FillFields = prep.usernameFilled && !prep.passwordFilled ? 'username'
        : prep.passwordFilled && !prep.usernameFilled ? 'password' : 'both'
      return { ok: true, approvalInput }
    },
    async requestApproval(browser, origin, input, signal) {
      const fill = await requestFill(browser, origin, { signal, fields: input })
      if (!fill.ok) return fill
      credential = fill.credential
      return { ok: true, approved: { credential, matchKind: fill.matchKind } }
    },
    async fill(ctx, approved) {
      const [injection] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillLoginSurface', ctx.origin, ctx.token, approved.credential, 'fill')
      const outcome = normalizeFillOutcome(injection?.result)
      return outcome.ok && !outcome.usernameFilled && !outcome.passwordFilled ? { ok: false, code: 'no-fields' } : outcome
    },
    async cleanup(ctx) {
      redactCredential({ credential })
      if (!prepared) return
      await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillLoginSurface', ctx.origin, ctx.token, null, 'clear')
    },
    events: update ? {
      inspectionStarted: () => update({ type: 'inspection-started' }),
      inspectionCompleted: (inspection, documentToken) => update({ type: 'inspection-completed', inspection, documentToken }),
      approvalReceived: (approved) => update({ type: 'approval-received', credential: approved.credential }),
    } : undefined,
  }
}

interface IssuedHandle {
  tabId: number
  origin: string
  handle: string
}

async function reportFill(browser: Browser, issued: IssuedHandle, filled: boolean): Promise<void> {
  try {
    await requestPending(browser, issued.origin, issued.handle, filled ? 'filled' : 'notFilled')
  } catch { /* noop */ }
}

type ApprovedChange = { credential: Credential; newPassword: string }

const PASSWORD_LIMIT_TOO_SHORT = 'password-limit-too-short'

function passwordChangeSurface(style: PasswordStyle): {
  fill: FillSurface<ReadyPasswordChange, PasswordStyle, ApprovedChange, PasswordChangeOutcome>
  issued: () => IssuedHandle | undefined
} {
  let prepared = false
  let capturedTabId = 0
  let issued: IssuedHandle | undefined
  const fill: FillSurface<ReadyPasswordChange, PasswordStyle, ApprovedChange, PasswordChangeOutcome> = {
    resolvePage: topLevelPage,
    async inspect({ browser, tabId, origin }) {
      capturedTabId = tabId
      await installContentBridge(browser, tabId)
      const [injection] = await injectBridgeInspection(browser, { tabId }, 'sesameInspectPasswordSurface')
      const kind = injection?.result
      if (kind === 'password-change') return { ok: true, ready: { origin } }
      if (kind === 'none') return { ok: false, code: 'no-fields' }
      if (kind === 'ambiguous') return { ok: false, code: 'multiple-matches' }
      return { ok: false, code: 'not-password-change-form' }
    },
    async prepare(ctx) {
      const [preparation] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId }, 'sesameFillPasswordChangeSurface', ctx.origin, ctx.token, null, null, 'prepare')
      const prep = normalizePasswordChangeOutcome(preparation?.result)
      if (!prep.ok) return prep
      prepared = true
      const fitted = fitPasswordStyle(style, prep.maxLength)
      return fitted ? { ok: true, approvalInput: fitted } : { ok: false, code: PASSWORD_LIMIT_TOO_SHORT }
    },
    async requestApproval(browser, origin, fitted, signal) {
      const change = await requestChange(browser, origin, fitted, { signal })
      if (!change.ok) return change
      issued = { tabId: capturedTabId, origin, handle: change.changed.handle }
      return {
        ok: true,
        approved: { credential: { username: '', password: change.changed.currentPassword }, newPassword: change.changed.newPassword },
      }
    },
    async fill(ctx, approved) {
      try {
        const [injection] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId }, 'sesameFillPasswordChangeSurface', ctx.origin, ctx.token, approved.credential, approved.newPassword, 'fill')
        return normalizePasswordChangeOutcome(injection?.result)
      } finally {
        redactCredential({ credential: approved.credential })
        approved.newPassword = ''
      }
    },
    async cleanup(ctx) {
      if (!prepared) return
      await injectBridgeFill(ctx.browser, { tabId: ctx.tabId }, 'sesameFillPasswordChangeSurface', ctx.origin, ctx.token, null, null, 'clear')
    },
  }
  return { fill, issued: () => issued }
}

type ReadyRegistration = { origin: string }
type ApprovedCreate = { password: string; username?: string }

function registrationSurface(style: PasswordStyle): {
  fill: FillSurface<ReadyRegistration, PasswordStyle, ApprovedCreate, RegistrationOutcome>
  issued: () => (IssuedHandle & { usernameAttached: boolean }) | undefined
} {
  let prepared = false
  let capturedTabId = 0
  let issued: (IssuedHandle & { usernameAttached: boolean }) | undefined
  const fill: FillSurface<ReadyRegistration, PasswordStyle, ApprovedCreate, RegistrationOutcome> = {
    resolvePage: topLevelPage,
    async inspect({ browser, tabId, origin }) {
      capturedTabId = tabId
      await installContentBridge(browser, tabId)
      const [injection] = await injectBridgeInspection(browser, { tabId }, 'sesameInspectPasswordSurface')
      const kind = injection?.result
      if (kind === 'registration') return { ok: true, ready: { origin } }
      if (kind === 'none') return { ok: false, code: 'no-fields' }
      if (kind === 'ambiguous') return { ok: false, code: 'multiple-matches' }
      if (kind === 'password-change') return { ok: false, code: 'password-change-form' }
      return { ok: false, code: 'not-registration-form' }
    },
    async prepare(ctx) {
      const [preparation] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId }, 'sesameFillGeneratedRegistration', ctx.origin, ctx.token, null, 'prepare')
      const prep = normalizeRegistrationOutcome(preparation?.result)
      if (!prep.ok) return prep
      prepared = true
      const fitted = fitPasswordStyle(style, prep.maxLength)
      return fitted ? { ok: true, approvalInput: fitted } : { ok: false, code: PASSWORD_LIMIT_TOO_SHORT }
    },
    async requestApproval(browser, origin, fitted, signal) {
      const created = await requestCreate(browser, origin, fitted, { signal })
      if (!created.ok) return created
      const username = created.created.username
      issued = {
        tabId: capturedTabId,
        origin,
        handle: created.created.handle,
        usernameAttached: typeof username === 'string' && username.length > 0,
      }
      return {
        ok: true,
        approved: username ? { password: created.created.password, username } : { password: created.created.password },
      }
    },
    async fill(ctx, approved) {
      try {
        const [injection] = await injectBridgeFill(
          ctx.browser,
          { tabId: ctx.tabId },
          'sesameFillGeneratedRegistration',
          ctx.origin,
          ctx.token,
          approved.password,
          'fill',
          approved.username ?? null,
        )
        return normalizeRegistrationOutcome(injection?.result)
      } finally {
        approved.password = ''
        approved.username = ''
      }
    },
    async cleanup(ctx) {
      if (!prepared) return
      await injectBridgeFill(ctx.browser, { tabId: ctx.tabId }, 'sesameFillGeneratedRegistration', ctx.origin, ctx.token, null, 'clear')
    },
  }
  return { fill, issued: () => issued }
}

function identitySurface(): FillSurface<ReadyIdentityInspection, readonly IdentityFieldKey[], IdentityFields, IdentityFillOutcome> {
  let prepared = false
  let frameId = 0
  return {
    resolvePage: topLevelPage,
    async inspect({ browser, tabId, origin, bridgeReady }) {
      if (!bridgeReady) await installContentBridge(browser, tabId, true)
      const injections = await injectBridgeInspection(browser, { tabId, allFrames: true }, 'sesameInspectIdentitySurface')
      const selected = selectSameOriginSurface(injections, origin, normalizeIdentityInspection)
      if (!selected.ok) return selected
      frameId = selected.frameId
      return { ok: true, ready: selected.ready }
    },
    async prepare(ctx, ready) {
      const [preparation] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillIdentitySurface', ctx.origin, ctx.token, null, 'prepare')
      const prep = normalizeIdentityFillOutcome(preparation?.result)
      if (!prep.ok) return prep
      prepared = true
      return { ok: true, approvalInput: ready.fields }
    },
    async requestApproval(browser, origin, input, signal) {
      const fill = await requestIdentityFill(browser, origin, input, { signal })
      return fill.ok ? { ok: true, approved: fill.identity } : fill
    },
    async fill(ctx, approved) {
      const [injection] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillIdentitySurface', ctx.origin, ctx.token, approved, 'fill')
      redactIdentity({ identity: approved })
      return normalizeIdentityFillOutcome(injection?.result)
    },
    async cleanup(ctx) {
      if (!prepared) return
      await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillIdentitySurface', ctx.origin, ctx.token, null, 'clear')
    },
  }
}

function oneTimeCodeSurface(): FillSurface<
  Extract<OneTimeCodeInspection, { ok: true }>,
  OneTimeCodeKind,
  { totpCode: string; remainingSeconds: number },
  OneTimeCodeFillOutcome
> {
  let prepared = false
  let frameId = 0
  return {
    resolvePage: topLevelPage,
    async inspect({ browser, tabId, origin, bridgeReady }) {
      if (!bridgeReady) await installContentBridge(browser, tabId, true)
      const injections = await injectBridgeInspection(browser, { tabId, allFrames: true }, 'sesameInspectOneTimeCodeSurface')
      const selected = selectSameOriginSurface(injections, origin, normalizeOneTimeCodeInspection)
      if (!selected.ok) return selected
      frameId = selected.frameId
      return { ok: true, ready: selected.ready }
    },
    async prepare(ctx, ready) {
      const [preparation] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillOneTimeCodeSurface', ctx.origin, ctx.token, null, 'prepare')
      const prep = normalizeOneTimeCodeFillOutcome(preparation?.result)
      if (!prep.ok) return prep
      prepared = true
      return { ok: true, approvalInput: ready.kind }
    },
    async requestApproval(browser, origin, _input, signal) {
      const result = await requestTotpCode(browser, origin, { signal })
      return result.ok ? { ok: true, approved: result } : result
    },
    async fill(ctx, approved) {
      try {
        const [injection] = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillOneTimeCodeSurface', ctx.origin, ctx.token, approved.totpCode, 'fill')
        return normalizeOneTimeCodeFillOutcome(injection?.result)
      } finally {
        approved.totpCode = ''
      }
    },
    async cleanup(ctx) {
      if (!prepared) return
      await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: [frameId] }, 'sesameFillOneTimeCodeSurface', ctx.origin, ctx.token, null, 'clear')
    },
  }
}

async function runFill(
  browser: Browser,
  operation: FillOperation,
  update: (event: Parameters<typeof transition>[1]) => FillContext,
  lastFill?: LastFillTracker,
): Promise<FillContext> {
  let tabId: number | undefined
  const result = await runSurfaceFill(browser, {
    ...operation,
    bindTab(id) {
      operation.bindTab(id)
      tabId = id
      lastFill?.clear(id)
    },
  }, loginSurface(update))
  if (!result.ok) return update({ type: 'failed', code: result.code, lookalike: result.lookalike })
  const summary = {
    usernameFilled: result.outcome.usernameFilled,
    passwordFilled: result.outcome.passwordFilled,
    matchKind: result.approved.matchKind,
  }
  if (tabId !== undefined && !operation.signal.aborted) lastFill?.record(tabId, summary)
  return update({ type: 'fill-completed', ...summary })
}

async function runIdentityFill(browser: Browser, operation: FillOperation): Promise<IdentityFillResult> {
  const result = await runSurfaceFill(browser, operation, identitySurface())
  return result.ok ? { ok: true, filledFields: result.outcome.filledFields } : result
}

function withCheckTimeout<T>(run: () => Promise<T>, timeoutMs: number, failed: T): Promise<T> {
  if (timeoutMs <= 0) return Promise.resolve(failed)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(failed), timeoutMs)
    run().then(
      (value) => { clearTimeout(timer); resolve(value) },
      () => { clearTimeout(timer); resolve(failed) },
    )
  })
}

async function installContentBridge(browser: Browser, tabId: number, allFrames = false): Promise<void> {
  await browser.scripting.executeScript({
    target: { tabId, allFrames },
    files: ['content.js'],
  })
}

export function normalizeCardInspection(raw: unknown, expectedOrigin: string, frameId = 0): CardFrameInspection {
  if (!isRecord(raw)) return { state: 'unavailable', code: 'no-fields' }
  if (!Number.isInteger(frameId) || frameId < 0) return { state: 'unavailable', code: 'no-fields' }
  if (raw.ok === false) {
    return Object.keys(raw).length === 2
      && typeof raw.code === 'string'
      && ['no-fields', 'untrusted-frame', 'insecure-page', 'content-bridge-unavailable'].includes(raw.code)
      ? { state: 'unavailable', code: raw.code }
      : { state: 'unavailable', code: 'no-fields' }
  }
  if (raw.ok !== true
    || Object.keys(raw).length !== 4
    || typeof raw.origin !== 'string'
    || typeof raw.embedded !== 'boolean'
    || raw.embedded !== (frameId !== 0)
    || !Array.isArray(raw.fields)
    || raw.fields.length === 0
    || new Set(raw.fields).size !== raw.fields.length
    || raw.fields.some((field) => typeof field !== 'string' || !CARD_FIELD_KEYS.includes(field as CardFieldKey))) {
    return { state: 'unavailable', code: 'no-fields' }
  }
  if (frameId === 0 && raw.origin !== expectedOrigin) return { state: 'unavailable', code: 'no-fields' }
  if (frameId !== 0 && raw.origin !== 'https://js.stripe.com') return { state: 'unavailable', code: 'untrusted-frame' }
  return {
    state: 'ready',
    fields: raw.fields as CardFieldKey[],
    origin: raw.origin,
    frameId,
  }
}

function injectBridgeInspection(browser: Browser, target: ScriptTarget, name: string, ...args: string[]) {
  return browser.scripting.executeScript({ target, func: invokeBridgeInspection, args: [name, ...args] })
}

function injectBridgeFill(browser: Browser, target: ScriptTarget, ...args: unknown[]) {
  return browser.scripting.executeScript({ target, func: invokeBridgeFill, args })
}

function invokeBridgeInspection(...args: unknown[]): unknown {
  const [name, expectedOrigin] = args
  if (expectedOrigin && location.origin !== expectedOrigin) {
    return { ok: false, code: window === window.top ? 'invalid-inspection' : 'no-fields' }
  }
  if (typeof name !== 'string') return { ok: false, code: 'content-bridge-unavailable' }
  const bridge = globalThis as Record<string, unknown>
  const inspect = bridge[name]
  if (expectedOrigin && window !== window.top && typeof bridge.sesameInspectPasswordSurface === 'function') {
    const purpose = bridge.sesameInspectPasswordSurface()
    if (purpose === 'registration' || purpose === 'password-change') return { ok: false, code: 'no-fields' }
  }
  return typeof inspect === 'function' ? inspect() : { ok: false, code: 'content-bridge-unavailable' }
}

function invokeBridgeFill(...bridgeArgs: unknown[]): unknown {
  const [name, ...args] = bridgeArgs
  if (typeof name !== 'string') return { ok: false, code: 'content-bridge-unavailable' }
  const fill = (globalThis as Record<string, unknown>)[name]
  return typeof fill === 'function' ? fill(...args) : { ok: false, code: 'content-bridge-unavailable' }
}

function cardSurface(): FillSurface<CardSurface, CardFieldKey[], CardFields, CardFillResult> {
  const preparedTargets: CardFrameTarget[] = []
  let prepared = false
  let approvedCard: CardFields | undefined
  return {
    resolvePage: httpOnlyPage,
    async inspect({ browser, tabId, origin, bridgeReady }) {
      if (!bridgeReady) await installContentBridge(browser, tabId, true)
      const injections = await injectBridgeInspection(browser, { tabId, allFrames: true }, 'sesameInspectCardSurface')
      const inspections = injections.map((injection) => normalizeCardInspection(injection.result, origin, injection.frameId ?? -1))
      const ready = inspections.filter((inspection): inspection is CardFrameInspection & {
        state: 'ready'
        fields: CardFieldKey[]
        origin: string
        frameId: number
      } => inspection.state === 'ready'
        && inspection.origin !== undefined
        && inspection.fields !== undefined
        && inspection.frameId !== undefined)
      if (ready.length === 0) {
        return inspections.some((inspection) => inspection.code === 'untrusted-frame')
          ? { ok: false, code: 'untrusted-frame' }
          : { ok: false, code: 'no-fields' }
      }
      const grouped = new Map<string, CardFrameTarget & { fields: CardFieldKey[] }>()
      for (const inspection of ready) {
        const target = grouped.get(inspection.origin) ?? { origin: inspection.origin, frameIds: [], fields: [] }
        if (!target.frameIds.includes(inspection.frameId)) target.frameIds.push(inspection.frameId)
        for (const field of inspection.fields) {
          if (!target.fields.includes(field)) target.fields.push(field)
        }
        grouped.set(inspection.origin, target)
      }
      const targets = [...grouped.values()]
      return {
        ok: true,
        ready: {
          fields: [...new Set(targets.flatMap((target) => target.fields))],
          embedded: targets.some((target) => target.frameIds.some((frameId) => frameId !== 0)),
          targets,
        },
      }
    },
    async prepare(ctx, surface) {
      const requestedFields = new Set<CardFieldKey>()
      for (const target of surface.targets) {
        const preparations = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: target.frameIds }, 'sesameFillCardSurface', target.origin, ctx.token, null, 'prepare')
        const fields = collectCardFillFields(preparations.map((preparation) => preparation.result))
        if (fields.length > 0) preparedTargets.push(target)
        for (const field of fields) requestedFields.add(field)
      }
      if (requestedFields.size === 0) return { ok: false, code: 'no-fields' }
      prepared = true
      return { ok: true, approvalInput: [...requestedFields] }
    },
    async requestApproval(browser, origin, input, signal) {
      const fill = await requestCardFill(browser, origin, input, { signal })
      if (!fill.ok) return fill
      approvedCard = fill.card
      return { ok: true, approved: approvedCard }
    },
    async fill(ctx) {
      const writtenFields = new Set<CardFieldKey>()
      for (const target of preparedTargets) {
        const writes = await injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: target.frameIds }, 'sesameFillCardSurface', target.origin, ctx.token, approvedCard, 'fill')
        for (const field of collectCardFillFields(writes.map((write) => write.result))) writtenFields.add(field)
      }
      const filledFields = [...writtenFields]
      return filledFields.length ? { ok: true, filledFields } : { ok: false, code: 'field-write-failed' }
    },
    async cleanup(ctx) {
      if (approvedCard) redactCard(approvedCard)
      if (!prepared) return
      await Promise.allSettled(preparedTargets.map((target) => injectBridgeFill(ctx.browser, { tabId: ctx.tabId, frameIds: target.frameIds }, 'sesameFillCardSurface', target.origin, ctx.token, null, 'clear')))
    },
  }
}

function collectCardFillFields(results: unknown[]): CardFieldKey[] {
  const fields = new Set<CardFieldKey>()
  for (const result of results) {
    if (!isRecord(result) || result.ok !== true || !Array.isArray(result.filledFields)) continue
    for (const field of result.filledFields) {
      if (typeof field === 'string' && CARD_FIELD_KEYS.includes(field as CardFieldKey)) fields.add(field as CardFieldKey)
    }
  }
  return [...fields]
}

async function runCardFill(browser: Browser, operation: FillOperation): Promise<CardFillResult> {
  const result = await runSurfaceFill(browser, operation, cardSurface())
  return result.ok ? { ok: true, filledFields: result.outcome.filledFields } : result
}
