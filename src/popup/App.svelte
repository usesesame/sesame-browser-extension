<script lang="ts">
  import { onMount } from 'svelte'
  import {
    popupState, setChecking, setUnavailable, setDesktopOffline, setDesktopLocked, setReady,
    setHostname, setPageDiagnostic,
  } from './states/store'
  import type { OneTimeCodeKind } from '../content/one-time-code'
  import { FILLED, fillMatchExplanation } from '../shared/fill-match'
  import { lookalikeWarningForResult } from '../shared/lookalike-warning'
  import { oneTimeCodeSecondsMessage } from '../shared/one-time-code-copy'
  import { normalizeFillOrigin } from '../protocol/native'
  import { REGISTRATION_CHOICES, registrationChoiceStyle } from '../shared/password-choices'
  import { GENERATED_MESSAGES, acceptMessage, generatedMessage, type PendingKindView } from './generated-messages'
  import { pageSurfaceView, type PageKind } from './page-surfaces'
  import { SAVE_MESSAGES } from './login-messages'
  import { FILL_MESSAGES, failureMessage } from '../shared/fill-messages'
  import { createRevisionGate } from './pending-revision'
  import {
    CHECKING_PRESENTATION, CONNECTION_RESPONSE_TIMEOUT_MS, DESKTOP_RELEASES_URL, presentConnection, type ConnectionPresentation,
  } from '../protocol/connection-presentation'
  import {
    activateInlineButton, inlineButtonRegistered, GLOBAL_HTTPS_PATTERN, inlinePermissionMode, loadInlineSettings, originPattern, setSitePaused,
  } from '../permissions/inline-access'
  import Header from './components/Header.svelte'
  import StatusCard from './components/StatusCard.svelte'
  import Icon from '../shared/Icon.svelte'
  import Shortcuts from '../shared/Shortcuts.svelte'
  import { SESAME_LINKS } from '../shared/links'
  import FillButton from './components/FillButton.svelte'
  import Feedback from './components/Feedback.svelte'
  import { CARD_FILLED, IDENTITY_FILLED, LOGIN_SAVED } from './feedback-tone'
  import Diagnostics from './components/Diagnostics.svelte'

  const RECONNECT_DELAY_MS = 4_000
  const POPUP_RESPONSE_TIMEOUT_MS = CONNECTION_RESPONSE_TIMEOUT_MS
  const PAGE_CHECK_TIMEOUT_MS = 6_000

  interface PageState {
    kind: PageKind
    code: string
    hostname: string
    hasUsernameField: boolean
    hasPasswordField: boolean
  }

  let page: PageState = { kind: 'checking', code: 'checking', hostname: '', hasUsernameField: false, hasPasswordField: false }
  let identityFields: string[] = []
  let cardFields: string[] = []
  let cardWorking = false
  let cardFeedback = ''
  let identityWorking = false
  let identityFeedback = ''
  let codeKind: OneTimeCodeKind | null = null
  let codeWorking = false
  let codeFeedback = ''
  let activeTabId: number | null = null
  let activeOrigin = ''
  let inlineGlobalEnabled = false
  let inlineActivationFailed = false
  let inlineRevision = 0
  let inlineLegacyAccess = false
  let inlineSitePaused = false
  let inlineWorking = false
  let inlineFeedback = ''
  let desktopState = 'checking'
  let desktopFillAvailable = false
  let connection: ConnectionPresentation = CHECKING_PRESENTATION
  let checkingDesktop = false
  let refreshing = false
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let fillWorking = false
  let desktopOpening = false
  let fillFeedback = ''
  let passwordChoice: string = REGISTRATION_CHOICES[0][0]
  let registrationWorking = false
  let changeWorking = false
  let saveArmed = false
  let saveWorking = false
  let saveFeedback = ''
  let pendingKind: PendingKindView = null
  let pendingWorking = false
  let pendingFeedback = ''
  const pendingRevision = createRevisionGate()

  onMount(() => {
    void refreshAll()
    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer)
    }
  })

  function scheduleReconnect() {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => { void checkDesktop(true) }, RECONNECT_DELAY_MS)
  }

  async function checkDesktop(automatic = false) {
    if (checkingDesktop) return
    checkingDesktop = true
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = null
    if (!automatic) setChecking()
    try {
      const response = await withTimeout(chrome.runtime.sendMessage({ type: 'sesame:connect', force: !automatic }), POPUP_RESPONSE_TIMEOUT_MS)
      applyConnectionState(response)
      if (response?.state === 'unavailable' || response?.state === 'desktop-offline' || response?.state === 'desktop-locked') {
        scheduleReconnect()
      }
    } catch {
      desktopState = 'unavailable'
      desktopFillAvailable = false
      connection = presentConnection('extension-response-timeout')
      setUnavailable(
        'extension-response-timeout',
        connection.title,
        connection.message,
        { code: 'extension-response-timeout', checkedAt: new Date().toISOString(), extensionVersion: chrome.runtime.getManifest().version },
      )
      scheduleReconnect()
    } finally {
      checkingDesktop = false
    }
  }

  function applyConnectionState(response: any) {
    desktopState = response?.state ?? 'unavailable'
    desktopFillAvailable = desktopState === 'ready' || desktopState === 'desktop-locked' || desktopState === 'desktop-offline'
    if (response?.diagnostic?.code && response.diagnostic.code !== 'connected') {
      const code = response.diagnostic.code as string
      connection = presentConnection(code)
      setUnavailable(code, connection.title, connection.message, response.diagnostic)
      return
    }
    if (desktopState === 'desktop-offline') {
      connection = presentConnection('desktop-unavailable')
      setDesktopOffline(connection.title, connection.message)
    } else if (desktopState === 'desktop-locked') {
      connection = presentConnection('vault-locked')
      setDesktopLocked(connection.title, connection.message)
    } else if (desktopState === 'ready') {
      connection = presentConnection('connected')
      setReady(false)
    } else {
      const code = response?.diagnostic?.code ?? 'extension-error'
      connection = presentConnection(code)
      setUnavailable(code, connection.title, connection.message, response?.diagnostic)
    }
  }

  function pageActionLabel(state: string, action: string): string {
    if (state === 'desktop-locked') return `Unlock and ${action.toLowerCase()}`
    if (state === 'desktop-offline') return `Open Sesame and ${action.toLowerCase()}`
    return action
  }

  function waitingForDesktopMessage(state: string): string {
    if (state === 'desktop-offline') return 'Opening Sesame…'
    if (state === 'desktop-locked') return 'Unlock Sesame…'
    return 'Waiting for approval…'
  }

  async function inspectPage() {
    const revision = ++inlineRevision
    page = { kind: 'checking', code: 'checking', hostname: '', hasUsernameField: false, hasPasswordField: false }
    inlineFeedback = ''
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      activeTabId = Number.isInteger(tab?.id) ? tab.id! : null
      const parsed = tab?.url ? new URL(tab.url) : null
      const origin = normalizeFillOrigin(parsed?.origin)
      page.hostname = parsed && /^https?:$/.test(parsed.protocol) ? parsed.hostname : ''
      setHostname(page.hostname)
      activeOrigin = originPattern(origin ?? '') ? origin! : ''
      if (activeTabId === null || !origin) throw new Error('restricted page')
    } catch {
      activeTabId = null
      activeOrigin = ''
      page = { ...page, kind: 'restricted', code: 'page-restricted' }
    }
    try {
      const [permissions, settings] = await Promise.all([
        chrome.permissions.getAll(),
        loadInlineSettings(),
      ])
      const permissionMode = inlinePermissionMode(permissions.origins)
      const registered = permissionMode === 'global' && await inlineButtonRegistered()
      if (revision === inlineRevision) {
        inlineGlobalEnabled = registered
        inlineActivationFailed = permissionMode === 'global' && !registered
        inlineLegacyAccess = permissionMode === 'legacy-sites'
        inlineSitePaused = activeOrigin ? settings.pausedOrigins.includes(activeOrigin) : false
      }
    } catch {
      if (revision === inlineRevision) {
        inlineGlobalEnabled = false
        inlineActivationFailed = false
        inlineSitePaused = false
      }
    }
    identityFields = []
    identityFeedback = ''
    cardFields = []
    cardFeedback = ''
    codeKind = null
    const canReadResult = activeTabId !== null
    if (canReadResult) {
      let surfaces: unknown
      try {
        surfaces = await withTimeout(chrome.runtime.sendMessage({ type: 'sesame:inspect-surfaces' }), PAGE_CHECK_TIMEOUT_MS)
      } catch {
        surfaces = undefined
      }
      applyPageSurfaces(surfaces)
    }
    const saveState = activeTabId === null ? { armed: false } : await querySaveState(activeTabId)
    const saveSurface = page.kind === 'registration' || page.kind === 'password-change'
    saveArmed = saveSurface && saveState.armed
    saveFeedback = ''
    const pendingTabId = activeTabId
    const pendingRead = await pendingRevision.read(async () => pendingTabId === null ? null : queryPending(pendingTabId))
    if (pendingRead.current) pendingKind = pendingRead.value
    setPageDiagnostic({
      code: page.code,
      hasUsernameField: page.hasUsernameField,
      hasPasswordField: page.hasPasswordField,
      surfaceKind: page.kind,
    })
    if (canReadResult) await loadLastFillResult()
  }

  function applyPageSurfaces(surfaces: unknown) {
    const view = pageSurfaceView(surfaces)
    if (view.kind === 'restricted' && (surfaces as { state?: unknown } | undefined)?.state === 'restricted') {
      activeTabId = null
      activeOrigin = ''
      inlineSitePaused = false
    }
    page = { ...page, kind: view.kind, code: view.code, hasUsernameField: view.hasUsernameField, hasPasswordField: view.hasPasswordField }
    identityFields = view.identityFields
    cardFields = view.cardFields
    cardFeedback = view.cardFeedback
    codeKind = view.codeKind
  }

  async function enableInlineEverywhere() {
    if (inlineWorking) return
    inlineWorking = true
    inlineRevision++
    inlineFeedback = ''
    try {
      const granted = inlineActivationFailed || await chrome.permissions.request({ origins: [GLOBAL_HTTPS_PATTERN] })
      if (!granted) {
        inlineFeedback = 'Website access was not granted.'
        return
      }
      const activation = await activateInlineButton()
      inlineActivationFailed = activation === 'retry'
      inlineGlobalEnabled = activation === 'active'
      if (activation === 'no-access') inlineFeedback = 'Check website access and try again.'
      if (!inlineGlobalEnabled) return
      inlineLegacyAccess = false
      if (activeTabId !== null && activeOrigin && !inlineSitePaused) {
        await chrome.scripting.executeScript({ target: { tabId: activeTabId }, files: ['content-overlay.js'] })
      }
    } catch {
      inlineFeedback = 'Could not enable website access. Reload the extension and try again.'
    } finally {
      inlineWorking = false
    }
  }

  async function toggleSitePause() {
    if (!inlineGlobalEnabled || !activeOrigin || activeTabId === null || inlineWorking) return
    inlineWorking = true
    inlineRevision++
    inlineFeedback = ''
    try {
      inlineSitePaused = !inlineSitePaused
      await setSitePaused(activeOrigin, inlineSitePaused)
      await chrome.runtime.sendMessage({ type: 'sesame:sync-inline-overlay' })
      if (inlineSitePaused) {
        await chrome.scripting.executeScript({ target: { tabId: activeTabId }, func: detachInlineButton })
      } else {
        await chrome.scripting.executeScript({ target: { tabId: activeTabId }, files: ['content-overlay.js'] })
      }
    } catch {
      inlineSitePaused = !inlineSitePaused
      inlineFeedback = 'Could not update this site exception.'
    } finally {
      inlineWorking = false
    }
  }

  function detachInlineButton() {
    const target = globalThis as typeof globalThis & { sesameDetachInlineButton?: () => void }
    target.sesameDetachInlineButton?.()
    target.sesameDetachInlineButton = undefined
  }

  async function openDesktop() {
    if (desktopOpening) return
    desktopOpening = true
    fillFeedback = ''
    try {
      const result = await withTimeout(
        chrome.runtime.sendMessage({ type: 'sesame:open-desktop' }),
        POPUP_RESPONSE_TIMEOUT_MS,
      )
      if (result?.state === 'opened') {
        scheduleReconnect()
      } else {
        fillFeedback = 'Open Sesame from your desktop.'
      }
    } catch {
      fillFeedback = 'Open Sesame from your desktop.'
    } finally {
      desktopOpening = false
    }
  }

  function openDesktopDownload() {
    void chrome.tabs.create({ url: DESKTOP_RELEASES_URL })
  }

  async function fill() {
    if (fillWorking || !desktopFillAvailable) return
    fillWorking = true
    fillFeedback = ''
    const port = chrome.runtime.connect({ name: 'sesame:fill' })
    const result = await new Promise<any>((resolve) => {
      let settled = false
      const finish = (value: any) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      port.onMessage.addListener((message) => { finish(message); port.disconnect() })
      port.onDisconnect.addListener(() => finish({ state: 'unavailable', code: 'fill-interrupted' }))
      port.postMessage({ type: 'start' })
    })
    fillWorking = false
    if (desktopState !== 'ready') void checkDesktop(true)
    if (result?.state === 'filled') {
      if (activeTabId !== null) await armSave(activeTabId)
      fillFeedback = fillMatchExplanation(result.matchKind) ?? FILLED
    } else {
      fillFeedback = failureMessage(result)
    }
  }

  function clearFilledNotes() {
    if (identityFeedback === IDENTITY_FILLED) identityFeedback = ''
    if (cardFeedback === CARD_FILLED) cardFeedback = ''
  }

  async function fillIdentity() {
    if (identityWorking || !desktopFillAvailable || identityFields.length === 0) return
    identityWorking = true
    identityFeedback = ''
    clearFilledNotes()
    const port = chrome.runtime.connect({ name: 'sesame:identity-fill' })
    const result = await new Promise<any>((resolve) => {
      let settled = false
      const finish = (value: any) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      port.onMessage.addListener((message) => { finish(message); port.disconnect() })
      port.onDisconnect.addListener(() => finish({ ok: false, code: 'fill-interrupted' }))
      port.postMessage({ type: 'start' })
    })
    identityWorking = false
    if (desktopState !== 'ready') void checkDesktop(true)
    identityFeedback = result?.ok === true
      ? IDENTITY_FILLED
      : failureMessage(result, 'identity')
  }

  async function fillCard() {
    if (cardWorking || !desktopFillAvailable || cardFields.length === 0) return
    cardWorking = true
    cardFeedback = ''
    clearFilledNotes()
    const port = chrome.runtime.connect({ name: 'sesame:card-fill' })
    const result = await new Promise<any>((resolve) => {
      let settled = false
      const finish = (value: any) => { if (!settled) { settled = true; resolve(value) } }
      port.onMessage.addListener((message) => { finish(message); port.disconnect() })
      port.onDisconnect.addListener(() => finish({ ok: false, code: 'fill-interrupted' }))
      port.postMessage({ type: 'start' })
    })
    cardWorking = false
    if (desktopState !== 'ready') void checkDesktop(true)
    cardFeedback = result?.ok === true ? CARD_FILLED : failureMessage(result, 'card')
  }

  async function fillCode() {
    if (codeWorking || !desktopFillAvailable || codeKind === null) return
    codeWorking = true
    codeFeedback = ''
    clearFilledNotes()
    try {
      const port = chrome.runtime.connect({ name: 'sesame:totp-fill' })
      const result = await new Promise<any>((resolve) => {
        let settled = false
        const finish = (value: any) => {
          if (settled) return
          settled = true
          resolve(value)
        }
        port.onMessage.addListener((message) => { finish(message); port.disconnect() })
        port.onDisconnect.addListener(() => finish({ ok: false, code: 'fill-interrupted' }))
        port.postMessage({ type: 'start' })
      })
      if (desktopState !== 'ready') void checkDesktop(true)
      const secondsMessage = oneTimeCodeSecondsMessage(
        result?.ok === true && typeof result.remainingSeconds === 'number' ? result.remainingSeconds : 0,
      )
      if (secondsMessage) {
        codeKind = null
        codeFeedback = secondsMessage
      } else {
        codeFeedback = failureMessage(result, 'totp')
      }
    } catch {
      codeFeedback = FILL_MESSAGES['fill-interrupted']
    } finally {
      codeWorking = false
    }
  }

  function runGenerated(portName: 'sesame:create-password' | 'sesame:change-password'): Promise<any> {
    const selected = registrationChoiceStyle(passwordChoice)
    const port = chrome.runtime.connect({ name: portName })
    return new Promise<any>((resolve) => {
      let settled = false
      const finish = (value: any) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      port.onMessage.addListener((message) => { finish(message); port.disconnect() })
      port.onDisconnect.addListener(() => finish({ state: 'unavailable', code: 'fill-interrupted' }))
      port.postMessage({ type: 'start', style: selected.style, size: selected.size })
    })
  }

  async function createPassword() {
    if (registrationWorking || activeTabId === null || !desktopFillAvailable) return
    registrationWorking = true
    pendingFeedback = ''
    fillFeedback = ''
    try {
      const result = await runGenerated('sesame:create-password')
      if (desktopState !== 'ready') void checkDesktop(true)
      if (result?.state === 'created') {
        setPendingKind('new')
        fillFeedback = ''
      } else {
        fillFeedback = generatedMessage(result, 'create')
      }
    } catch {
      fillFeedback = generatedMessage(null)
    } finally {
      registrationWorking = false
    }
  }

  async function changePassword() {
    if (changeWorking || activeTabId === null || !desktopFillAvailable) return
    changeWorking = true
    pendingFeedback = ''
    fillFeedback = ''
    try {
      const result = await runGenerated('sesame:change-password')
      if (desktopState !== 'ready') void checkDesktop(true)
      if (result?.state === 'changed' && !lookalikeWarningForResult(result)) {
        setPendingKind('change')
        fillFeedback = ''
      } else {
        fillFeedback = lookalikeWarningForResult(result) ?? generatedMessage(result)
      }
    } catch {
      fillFeedback = generatedMessage(null)
    } finally {
      changeWorking = false
    }
  }

  function setPendingKind(kind: PendingKindView) {
    pendingRevision.advance()
    pendingKind = kind
  }

  async function queryPending(tabId: number): Promise<PendingKindView> {
    try {
      const response = await withTimeout(chrome.runtime.sendMessage({ type: 'sesame:pending-state', tabId }), 4_000)
      return response?.pending === 'change' || response?.pending === 'new' ? response.pending : null
    } catch {
      return null
    }
  }

  async function acceptPending() {
    if (pendingWorking || activeTabId === null || pendingKind === null) return
    pendingWorking = true
    const kind = pendingKind
    const tabId = activeTabId
    if (desktopState === 'desktop-offline') pendingFeedback = 'Opening Sesame…'
    else if (desktopState === 'desktop-locked') pendingFeedback = 'Unlock Sesame…'
    try {
      const port = chrome.runtime.connect({ name: 'sesame:pending-accept' })
      const response = await new Promise<any>((resolve) => {
        let settled = false
        const finish = (value: any) => {
          if (settled) return
          settled = true
          resolve(value)
        }
        port.onMessage.addListener((message) => { finish(message); port.disconnect() })
        port.onDisconnect.addListener(() => finish({ code: 'host-disconnected' }))
        port.postMessage({ type: 'start', tabId })
      })
      if (desktopState !== 'ready') void checkDesktop(true)
      pendingFeedback = acceptMessage(response, kind)
      if (typeof response?.state === 'string' && response.state !== 'unconfirmed') setPendingKind(null)
      if (response?.code === 'pending-not-found') setPendingKind(null)
    } catch {
      pendingFeedback = acceptMessage(null, kind)
    } finally {
      pendingWorking = false
    }
  }

  function invokeSaveCurrentLogin(): unknown {
    const save = (globalThis as typeof globalThis & { sesameSaveCurrentLogin?: () => unknown }).sesameSaveCurrentLogin
    return typeof save === 'function' ? save() : { ok: false, code: 'save-failed' }
  }

  function normalizeSaveOutcome(value: unknown): { ok: true } | { ok: false; code: string } {
    if (typeof value !== 'object' || value === null) return { ok: false, code: 'save-failed' }
    const record = value as { ok?: unknown; code?: unknown }
    if (record.ok === true) return { ok: true }
    return { ok: false, code: typeof record.code === 'string' ? record.code : 'save-failed' }
  }

  async function querySaveState(tabId: number): Promise<{ armed: boolean }> {
    try {
      const response = await withTimeout(chrome.runtime.sendMessage({ type: 'sesame:save-state', tabId }), 4_000)
      return { armed: response?.armed === true }
    } catch {
      return { armed: false }
    }
  }

  async function loadLastFillResult() {
    try {
      const response = await withTimeout(chrome.runtime.sendMessage({ type: 'sesame:last-fill-result' }), 4_000)
      if (activeTabId === null) {
        if (response?.state === 'missed' && response.result?.code === 'shortcut-blocked') {
          fillFeedback = FILL_MESSAGES['shortcut-blocked']
        }
        return
      }
      if (response?.state === 'missed') {
        const result = response.result
        if (result?.code === 'multiple-matches' && (!result.surface || result.surface === 'login')
          && (page.kind === 'ambiguous' || page.kind === 'login' || page.kind === 'username')) return
        fillFeedback = failureMessage(result)
        return
      }
      if (response?.state !== 'filled') return
      const explanation = fillMatchExplanation(response.matchKind)
      if (explanation) fillFeedback = explanation
    } catch { /* noop */ }
  }

  async function armSave(tabId: number) {
    if (!activeOrigin) {
      saveArmed = false
      return
    }
    try {
      const response = await chrome.runtime.sendMessage({ type: 'sesame:arm-save', tabId, origin: activeOrigin })
      saveArmed = response?.armed === true && (page.kind === 'registration' || page.kind === 'password-change')
    } catch {
      saveArmed = false
    }
  }

  async function saveLogin() {
    if (saveWorking || activeTabId === null || !saveArmed) return
    saveWorking = true
    saveFeedback = ''
    try {
      await chrome.scripting.executeScript({ target: { tabId: activeTabId }, files: ['content.js'] })
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId: activeTabId },
        func: invokeSaveCurrentLogin,
      })
      const outcome = normalizeSaveOutcome(injection?.result)
      if (outcome.ok) {
        saveArmed = false
        saveFeedback = LOGIN_SAVED
      } else {
        saveFeedback = SAVE_MESSAGES[outcome.code] ?? 'Sesame could not save this login.'
      }
    } catch {
      saveFeedback = 'Sesame could not save this login.'
    } finally {
      saveWorking = false
    }
  }

  async function openSettings() {
    fillFeedback = ''
    try {
      await chrome.runtime.openOptionsPage()
    } catch {
      fillFeedback = 'Open Sesame from your browser extensions menu and choose Options.'
    }
  }

  function reloadExtension() {
    chrome.runtime.reload()
  }

  async function refreshAll() {
    if (refreshing || inlineWorking) return
    refreshing = true
    fillFeedback = ''
    await Promise.allSettled([checkDesktop(), inspectPage()])
    refreshing = false
  }

  function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('extension response timeout')), timeoutMs)
      promise.then(
        (value) => { clearTimeout(timer); resolve(value) },
        (error) => { clearTimeout(timer); reject(error) },
      )
    })
  }

  const PAGE_LINES: Record<Exclude<PageKind, 'none'>, string> = {
    checking: 'Checking this page',
    restricted: FILL_MESSAGES['page-restricted'],
    unchecked: FILL_MESSAGES['page-check-failed'],
    login: 'Sign-in page',
    username: 'Sign-in page',
    registration: 'Sesame keeps the new login.',
    'password-change': 'Fills your current password and creates a new one.',
    ambiguous: FILL_MESSAGES['multiple-matches'],
  }

  function otherFieldsLine(code: OneTimeCodeKind | null, card: string[], identity: string[]): string {
    if (code !== null) return 'One-time code'
    if (card.length > 0) return 'Payment form'
    return identity.length > 0 ? 'Details form' : 'No visible sign-in fields were found.'
  }

  $: phase = $popupState.phase
  $: subtitle = phase.name === 'ready' ? 'Connected'
    : phase.name === 'desktop-locked' ? 'Locked'
      : phase.name === 'desktop-offline' ? 'Desktop closed'
        : phase.name === 'unavailable' ? '' : 'Connecting…'
  $: pageTitle = page.hostname || (page.kind === 'checking' ? '' : page.kind === 'restricted' ? 'Browser page' : 'This page')
  $: pageLine = pendingKind && !desktopNeedsRecovery ? '' : page.kind === 'none' ? otherFieldsLine(codeKind, cardFields, identityFields) : PAGE_LINES[page.kind]
  $: pageFillable = page.kind === 'login' || page.kind === 'username'
  $: hasPageAction = Boolean(pendingKind) || page.kind === 'registration' || page.kind === 'password-change' || pageFillable || identityFields.length > 0 || cardFields.length > 0 || codeKind !== null
  $: desktopNeedsRecovery = desktopState === 'unavailable'
  $: pairingNeeded = desktopNeedsRecovery && (connection.action === 'pair' || connection.state === 'desktop-locked')
  $: desktopNeedsOpening = desktopNeedsRecovery || ((desktopState === 'desktop-offline' || desktopState === 'desktop-locked') && !hasPageAction)
  $: primaryAction = desktopNeedsRecovery
    ? 'connection'
    : pendingKind
      ? 'pending'
      : page.kind === 'registration' || page.kind === 'password-change'
        ? 'generate'
        : desktopNeedsOpening
          ? 'connection'
          : pageFillable
            ? 'login'
            : codeKind !== null
              ? 'code'
              : cardFields.length > 0
                ? 'card'
                : identityFields.length > 0
                  ? 'identity'
                  : saveArmed
                    ? 'save'
                    : 'none'
</script>

<main>
  <Header {subtitle} connected={phase.name === 'ready'} refreshing={refreshing || inlineWorking} onRefresh={refreshAll} onOpenSettings={openSettings} />

  <div class="sheet">
    {#if phase.name === 'unavailable'}
      <StatusCard title={phase.title} message={phase.message} />
    {/if}

    <section class="page panel">
      <div class="site" aria-live="polite">
        <h2 class="title" class:long={pageTitle.length > 24}>{pageTitle}</h2>
        {#if pageLine}<p class:seeking={page.kind === 'checking'}>{pageLine}</p>{/if}
      </div>

      {#if page.kind === 'checking' && !desktopNeedsRecovery}
        <div class="ghost" aria-hidden="true"></div>
      {:else}
        <div class="actions">
          {#if !desktopNeedsRecovery && pendingKind}
            <div class="group" aria-live="polite">
              <p class="waiting">{GENERATED_MESSAGES.waiting[pendingKind]}</p>
              <FillButton onClick={acceptPending} disabled={!desktopFillAvailable} loading={pendingWorking} loadingLabel="Telling Sesame…" label="The site accepted it" />
            </div>
          {:else if !desktopNeedsRecovery && (page.kind === 'registration' || page.kind === 'password-change')}
            <div class="group">
              <label class="format">
                <span>Password format</span>
                <select bind:value={passwordChoice} disabled={registrationWorking || changeWorking} aria-label="Password format">
                  {#each REGISTRATION_CHOICES as [value, label] (value)}
                    <option {value}>{label}</option>
                  {/each}
                </select>
              </label>
              {#if page.kind === 'registration'}
                <FillButton onClick={createPassword} disabled={!desktopFillAvailable} loading={registrationWorking} loadingLabel={waitingForDesktopMessage(desktopState)} label={pageActionLabel(desktopState, 'Create password')} />
              {:else}
                <FillButton onClick={changePassword} disabled={!desktopFillAvailable} loading={changeWorking} loadingLabel={waitingForDesktopMessage(desktopState)} label={pageActionLabel(desktopState, 'Change password')} />
              {/if}
            </div>
          {/if}
          <Feedback text={pendingFeedback} />
          {#if saveArmed && !desktopNeedsRecovery}
            <FillButton onClick={saveLogin} loading={saveWorking} loadingLabel={waitingForDesktopMessage(desktopState)} label={pageActionLabel(desktopState, 'Save this login')} secondary={primaryAction !== 'save'} />
          {/if}
          <Feedback text={saveFeedback} />
          {#if desktopNeedsOpening}
            {#if connection.action === 'install' || connection.action === 'update'}
              <FillButton onClick={openDesktopDownload} label={connection.actionLabel} secondary={primaryAction !== 'connection'} />
            {:else if connection.action === 'pair'}
              <FillButton onClick={openSettings} label={connection.actionLabel} />
            {:else if connection.action === 'open-desktop'}
              <FillButton
                onClick={openDesktop}
                disabled={checkingDesktop}
                loading={desktopOpening}
                loadingLabel={desktopState === 'desktop-locked' ? 'Opening Sesame…' : 'Starting Sesame…'}
                label={connection.actionLabel}
                secondary={primaryAction !== 'connection'}
              />
            {:else if connection.action === 'reload'}
              <FillButton onClick={reloadExtension} label={connection.actionLabel} secondary={primaryAction !== 'connection'} />
            {:else if connection.action === 'retry'}
              <FillButton onClick={refreshAll} disabled={refreshing || inlineWorking} loading={refreshing} loadingLabel="Checking…" label={connection.actionLabel} secondary={primaryAction !== 'connection'} />
            {/if}
          {:else if pageFillable}
            <FillButton onClick={fill} disabled={!desktopFillAvailable} loading={fillWorking} loadingLabel={waitingForDesktopMessage(desktopState)} label={pageActionLabel(desktopState, page.kind === 'username' ? 'Fill username' : 'Fill login')} secondary={primaryAction !== 'login'} done={fillFeedback === FILLED ? fillFeedback : ''} />
          {/if}
          {#if fillFeedback !== FILLED || desktopNeedsOpening || !pageFillable}<Feedback text={fillFeedback} />{/if}

          {#if !desktopNeedsRecovery && (identityFields.length > 0 || cardFields.length > 0 || codeKind !== null)}
            <div class="more" class:stacked={desktopState !== 'ready'} class:asking={identityWorking || cardWorking || codeWorking}>
              {#if identityFields.length > 0}
                <FillButton onClick={fillIdentity} disabled={!desktopFillAvailable} loading={identityWorking} loadingLabel={waitingForDesktopMessage(desktopState)} label={pageActionLabel(desktopState, 'Fill identity')} secondary={primaryAction !== 'identity'} done={identityFeedback === IDENTITY_FILLED ? IDENTITY_FILLED : ''} doneShort="Filled" />
              {/if}
              {#if cardFields.length > 0}
                <FillButton onClick={fillCard} disabled={!desktopFillAvailable} loading={cardWorking} loadingLabel={waitingForDesktopMessage(desktopState)} label={pageActionLabel(desktopState, 'Fill card')} secondary={primaryAction !== 'card'} done={cardFeedback === CARD_FILLED ? CARD_FILLED : ''} doneShort="Filled" />
              {/if}
              {#if codeKind !== null}
                <FillButton onClick={fillCode} disabled={!desktopFillAvailable} loading={codeWorking} loadingLabel={waitingForDesktopMessage(desktopState)} label={pageActionLabel(desktopState, 'Fill code')} secondary={primaryAction !== 'code'} />
              {/if}
            </div>
          {/if}
          {#if identityFeedback !== IDENTITY_FILLED}<Feedback text={identityFeedback} />{/if}
          {#if cardFeedback !== CARD_FILLED}<Feedback text={cardFeedback} />{/if}
          <Feedback text={codeFeedback} />
        </div>
      {/if}
    </section>

    {#if !pairingNeeded}
      <section class="inline-access">
        {#if !inlineGlobalEnabled}
          <div>
            <strong>Show Sesame on login fields</strong>
            <p>{inlineActivationFailed ? 'Sesame could not start the login button.' : inlineLegacyAccess ? 'Expand access to all HTTPS sites.' : 'This allows access to all HTTPS sites.'}</p>
          </div>
          <button class="btn small" type="button" disabled={inlineWorking} on:click={enableInlineEverywhere}>{inlineWorking ? 'Enabling…' : inlineActivationFailed ? 'Try again' : 'Enable'}</button>
        {:else}
          <strong role="status">{inlineSitePaused ? 'Paused on this site' : 'Available on login fields'}</strong>
          {#if activeOrigin}
            <button class="btn small" type="button" disabled={inlineWorking} on:click={toggleSitePause}>{inlineSitePaused ? 'Resume' : 'Pause here'}</button>
          {/if}
        {/if}
        {#if inlineFeedback}<p class="inline-feedback" role="status">{inlineFeedback}</p>{/if}
      </section>

      <details class="fold">
        <summary><Icon name="chevron" size={16} />Keyboard shortcuts</summary>
        <Shortcuts />
      </details>
    {/if}
    {#if phase.name === 'unavailable'}
      <Diagnostics diagnostic={$popupState.diagnostic} pageDiagnostic={$popupState.pageDiagnostic} />
    {/if}
  </div>

  <footer class="on-frame">
    <nav aria-label="Help">
      <a href={SESAME_LINKS.support} target="_blank" rel="noopener noreferrer">Support</a>
      <a href={SESAME_LINKS.privacy} target="_blank" rel="noopener noreferrer">Privacy</a>
    </nav>
  </footer>
</main>

<style>
  .sheet { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); margin: 0 .375rem; padding: .625rem .625rem var(--space-3); animation: sheet-in var(--t-in) var(--glide) both; }
  .page { display: grid; grid-template-columns: minmax(0, 1fr); gap: .875rem; padding: .875rem; }
  .site { min-width: 0; padding: .125rem .125rem 0; }
  .site h2 { min-height: 1.75rem; font-size: 1.375rem; line-height: 1.24; }
  .site h2.long { font-size: 1.125rem; }
  .site p { margin-top: .1875rem; color: var(--text-muted); font-size: var(--type-2); }
  .seeking { animation: breathe 1.3s ease-in-out infinite; }
  .ghost { height: var(--control-lg); border-radius: var(--radius-key); background: var(--soft); animation: breathe 1.3s ease-in-out infinite; }
  .actions, .group { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); }
  .actions:not(:has(> *)) { display: none; }
  .actions { animation: appear var(--t-mid) ease both; }
  .more { display: flex; gap: var(--space-2); }
  .more > :global(.action) { flex: 1 1 auto; }
  .more.stacked { flex-direction: column; }
  .more.asking:not(.stacked) > :global(.action:not(:has(.busy))) { display: none; }
  .more.asking > :global(.action:has(.busy)) { animation: appear var(--t-mid) ease both; }
  .more :global(.btn) { min-height: 2.375rem; padding-inline: var(--space-2); white-space: nowrap; }
  .waiting { margin-bottom: .25rem; padding-inline: .125rem; color: var(--text-2); }
  .format { display: flex; white-space: nowrap; align-items: center; justify-content: space-between; gap: var(--space-3); padding-left: .125rem; color: var(--text-2); }
  .format select { min-width: 0; flex: 0 1 11rem; }
  .inline-access { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-2) var(--space-3); align-items: center; min-height: 2.25rem; padding: 0 var(--space-2) 0 var(--space-4); }
  .inline-access strong { font-weight: var(--weight-medium); }
  .inline-access p { margin-top: .0625rem; color: var(--text-muted); font-size: var(--type-2); }
  .inline-access .inline-feedback { grid-column: 1 / -1; color: var(--warn-text); }
  .fold { margin-top: -.375rem; padding: 0 var(--space-4); }
  footer nav { display: flex; gap: var(--space-4); padding: .625rem 1.375rem .75rem; }
  footer a { border-radius: .25rem; color: var(--frame-ink-2); font-size: var(--type-2); text-decoration: none; transition: color var(--t-fast) ease; }
  footer a:hover { color: var(--frame-ink); text-decoration: underline; text-underline-offset: .1875rem; }
</style>
