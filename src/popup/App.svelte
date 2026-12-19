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
  import { FILL_MESSAGES, IDENTITY_MESSAGES, SAVE_MESSAGES, cardError, codeError, noFillableLoginMessage } from './login-messages'
  import { createRevisionGate } from './pending-revision'
  import {
    CHECKING_PRESENTATION, CONNECTION_RESPONSE_TIMEOUT_MS, DESKTOP_RELEASES_URL, presentConnection, type ConnectionPresentation,
  } from '../protocol/connection-presentation'
  import {
    activateInlineButton, inlineButtonRegistered, GLOBAL_HTTPS_PATTERN, inlinePermissionMode, loadInlineSettings, originPattern, setSitePaused,
  } from '../permissions/inline-access'
  import Header from './components/Header.svelte'
  import StatusCard from './components/StatusCard.svelte'
  import Shortcuts from '../shared/Shortcuts.svelte'
  import { SESAME_LINKS } from '../shared/links'
  import FillButton from './components/FillButton.svelte'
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

  function waitingForDesktopMessage(): string {
    if (desktopState === 'desktop-offline') return 'Opening Sesame…'
    if (desktopState === 'desktop-locked') return 'Unlock Sesame…'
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
      page.hostname = parsed?.hostname ?? ''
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
      port.onDisconnect.addListener(() => finish({ state: 'unavailable', code: 'host-disconnected' }))
      port.postMessage({ type: 'start' })
    })
    fillWorking = false
    if (desktopState !== 'ready') void checkDesktop(true)
    if (result?.state === 'filled') {
      if (activeTabId !== null) await armSave(activeTabId)
      fillFeedback = fillMatchExplanation(result.matchKind) ?? FILLED
    } else {
      fillFeedback = unavailableFillMessage(result)
    }
  }

  function unavailableFillMessage(result: any): string {
    if (result?.surface === 'totp') return codeError(result?.code)
    if (result?.surface === 'change' || result?.surface === 'create') {
      return lookalikeWarningForResult(result) ?? generatedMessage(result)
    }
    return lookalikeWarningForResult(result)
      ?? (result?.code === 'no-match' && page.hostname
        ? noFillableLoginMessage(page.hostname)
        : FILL_MESSAGES[result?.code] ?? 'Sesame could not fill this form.')
  }

  async function fillIdentity() {
    if (identityWorking || !desktopFillAvailable || identityFields.length === 0) return
    identityWorking = true
    identityFeedback = ''
    const port = chrome.runtime.connect({ name: 'sesame:identity-fill' })
    const result = await new Promise<any>((resolve) => {
      let settled = false
      const finish = (value: any) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      port.onMessage.addListener((message) => { finish(message); port.disconnect() })
      port.onDisconnect.addListener(() => finish({ ok: false, code: 'host-disconnected' }))
      port.postMessage({ type: 'start' })
    })
    identityWorking = false
    if (desktopState !== 'ready') void checkDesktop(true)
    identityFeedback = result?.ok === true
      ? 'Identity filled.'
      : IDENTITY_MESSAGES[result?.code] ?? 'Sesame could not fill this form.'
  }

  async function fillCard() {
    if (cardWorking || !desktopFillAvailable || cardFields.length === 0) return
    cardWorking = true
    cardFeedback = ''
    const port = chrome.runtime.connect({ name: 'sesame:card-fill' })
    const result = await new Promise<any>((resolve) => {
      let settled = false
      const finish = (value: any) => { if (!settled) { settled = true; resolve(value) } }
      port.onMessage.addListener((message) => { finish(message); port.disconnect() })
      port.onDisconnect.addListener(() => finish({ ok: false, code: 'host-disconnected' }))
      port.postMessage({ type: 'start' })
    })
    cardWorking = false
    if (desktopState !== 'ready') void checkDesktop(true)
    cardFeedback = result?.ok === true ? 'Card filled.' : cardError(result?.code)
  }

  async function fillCode() {
    if (codeWorking || !desktopFillAvailable || codeKind === null) return
    codeWorking = true
    codeFeedback = ''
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
        port.onDisconnect.addListener(() => finish({ ok: false, code: 'host-disconnected' }))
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
        codeFeedback = codeError(result?.code)
      }
    } catch {
      codeFeedback = 'Sesame could not fill the code.'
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
      port.onDisconnect.addListener(() => finish({ state: 'unavailable', code: 'host-disconnected' }))
      port.postMessage({ type: 'start', style: selected.style, size: selected.size })
    })
  }

  async function createPassword() {
    if (registrationWorking || activeTabId === null || !desktopFillAvailable) return
    registrationWorking = true
    pendingFeedback = ''
    fillFeedback = waitingForDesktopMessage()
    try {
      const result = await runGenerated('sesame:create-password')
      if (desktopState !== 'ready') void checkDesktop(true)
      if (result?.state === 'created') {
        setPendingKind('new')
        fillFeedback = ''
      } else {
        fillFeedback = generatedMessage(result)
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
    fillFeedback = waitingForDesktopMessage()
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
        fillFeedback = unavailableFillMessage(response.result)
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
        saveFeedback = 'Login saved.'
      } else {
        saveFeedback = SAVE_MESSAGES[outcome.code] ?? 'Sesame could not save this login.'
      }
    } catch {
      saveFeedback = 'Sesame could not save this login.'
    } finally {
      saveWorking = false
    }
  }

  function openSettings() {
    chrome.runtime.openOptionsPage()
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

  function pagePresentation(current: PageState) {
    if (current.kind === 'checking') return { title: 'Checking this page', message: '', badge: 'Checking', tone: 'neutral' as const }
    if (current.kind === 'restricted') return { title: 'Browser page', message: '', badge: 'Unavailable', tone: 'warning' as const }
    if (current.kind === 'unchecked') return { title: current.hostname || 'This page', message: 'Refresh to check this page again.', badge: 'Not checked', tone: 'warning' as const }
    if (current.kind === 'password-change') return { title: current.hostname || 'This page', message: 'Sesame fills your current password and creates a new one.', badge: 'Change form', tone: 'success' as const }
    if (current.kind === 'ambiguous') return { title: current.hostname || 'This page', message: 'More than one password form is visible.', badge: 'Ambiguous', tone: 'warning' as const }
    if (current.kind === 'registration') return { title: current.hostname || 'This page', message: 'Sesame saves the new login in the desktop app.', badge: 'Registration', tone: 'success' as const }
    if (current.kind === 'login') return { title: current.hostname || 'This page', message: '', badge: 'Sign-in', tone: 'success' as const }
    if (current.kind === 'username') return { title: current.hostname || 'This page', message: '', badge: 'Username', tone: 'neutral' as const }
    return { title: current.hostname || 'This page', message: 'No visible sign-in fields were found.', badge: '', tone: 'neutral' as const }
  }

  $: phase = $popupState.phase
  $: subtitle = phase.name === 'ready' ? 'Connected'
    : phase.name === 'desktop-locked' ? 'Locked'
      : phase.name === 'desktop-offline' ? 'Desktop closed'
        : phase.name === 'unavailable' ? '' : 'Connecting…'
  $: pageCard = pagePresentation(page)
  $: pageFillable = page.kind === 'login' || page.kind === 'username'
  $: hasPageAction = Boolean(pendingKind) || page.kind === 'registration' || page.kind === 'password-change' || pageFillable || identityFields.length > 0 || cardFields.length > 0 || codeKind !== null
  $: desktopNeedsRecovery = desktopState === 'unavailable'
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

  {#if phase.name === 'unavailable'}
    <StatusCard title={phase.title} message={phase.message} />
  {/if}

  <section class="page-context" class:success={pageCard.tone === 'success'} class:warning={pageCard.tone === 'warning'} aria-live="polite">
    <div><strong>{pageCard.title}</strong>{#if pageCard.message}<p>{pageCard.message}</p>{/if}</div>
    {#if pageCard.badge}<span class="page-badge">{pageCard.badge}</span>{/if}
  </section>

  {#if !desktopNeedsRecovery && pendingKind}
    <section class="pending-password" aria-live="polite">
      <p>{GENERATED_MESSAGES.waiting[pendingKind]}</p>
      <button class="generate-button" type="button" disabled={pendingWorking || !desktopFillAvailable} on:click={acceptPending}>{pendingWorking ? 'Telling Sesame…' : 'The site accepted it'}</button>
    </section>
  {:else if !desktopNeedsRecovery && (page.kind === 'registration' || page.kind === 'password-change')}
    <div class="generate-controls">
      <label class="password-format">
        <span>Password format</span>
        <select bind:value={passwordChoice} disabled={registrationWorking || changeWorking} aria-label="Password format">
          {#each REGISTRATION_CHOICES as [value, label] (value)}
            <option {value}>{label}</option>
          {/each}
        </select>
      </label>
      {#if page.kind === 'registration'}
        <button class="generate-button" type="button" disabled={registrationWorking || !desktopFillAvailable} on:click={createPassword}>{registrationWorking ? 'Creating…' : pageActionLabel(desktopState, 'Create password')}</button>
      {:else}
        <button class="generate-button" type="button" disabled={changeWorking || !desktopFillAvailable} on:click={changePassword}>{changeWorking ? 'Creating…' : pageActionLabel(desktopState, 'Change password')}</button>
      {/if}
    </div>
  {/if}
  {#if pendingFeedback}<p class="fill-feedback" role="status">{pendingFeedback}</p>{/if}
  {#if saveArmed}
    <FillButton onClick={saveLogin} loading={saveWorking} loadingLabel={waitingForDesktopMessage()} label={pageActionLabel(desktopState, 'Save this login')} secondary={primaryAction !== 'save'} />
  {/if}
  {#if saveFeedback}<p class="fill-feedback" role="status">{saveFeedback}</p>{/if}
  {#if desktopNeedsOpening}
    {#if connection.action === 'install' || connection.action === 'update'}
      <FillButton onClick={openDesktopDownload} label={connection.actionLabel} secondary={primaryAction !== 'connection'} />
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
    <FillButton onClick={fill} disabled={!desktopFillAvailable} loading={fillWorking} loadingLabel={waitingForDesktopMessage()} label={pageActionLabel(desktopState, page.kind === 'username' ? 'Fill username' : 'Fill login')} secondary={primaryAction !== 'login'} />
  {/if}
  {#if fillFeedback}<p class="fill-feedback" role="status">{fillFeedback}</p>{/if}

  {#if !desktopNeedsRecovery && identityFields.length > 0}
    <FillButton onClick={fillIdentity} disabled={!desktopFillAvailable} loading={identityWorking} loadingLabel={waitingForDesktopMessage()} label={pageActionLabel(desktopState, 'Fill identity')} secondary={primaryAction !== 'identity'} />
  {/if}
  {#if identityFeedback}<p class="fill-feedback" role="status">{identityFeedback}</p>{/if}

  {#if !desktopNeedsRecovery && cardFields.length > 0}
    <FillButton onClick={fillCard} disabled={!desktopFillAvailable} loading={cardWorking} loadingLabel={waitingForDesktopMessage()} label={pageActionLabel(desktopState, 'Fill card')} secondary={primaryAction !== 'card'} />
  {/if}
  {#if cardFeedback}<p class="fill-feedback" role="status">{cardFeedback}</p>{/if}

  {#if !desktopNeedsRecovery && codeKind !== null}
    <FillButton onClick={fillCode} disabled={!desktopFillAvailable} loading={codeWorking} loadingLabel={waitingForDesktopMessage()} label={pageActionLabel(desktopState, 'Fill code')} secondary={primaryAction !== 'code'} />
  {/if}
  {#if codeFeedback}<p class="fill-feedback" role="status">{codeFeedback}</p>{/if}

  <section class="inline-access">
    {#if !inlineGlobalEnabled}
      <div>
        <strong>Show Sesame on login fields</strong>
        <p>{inlineActivationFailed ? 'Sesame could not start the login button.' : inlineLegacyAccess ? 'Expand access to all HTTPS sites.' : 'This allows access to all HTTPS sites.'}</p>
      </div>
      <button type="button" disabled={inlineWorking} on:click={enableInlineEverywhere}>{inlineWorking ? 'Enabling…' : inlineActivationFailed ? 'Try again' : 'Enable'}</button>
    {:else}
      <strong role="status">{inlineSitePaused ? 'Paused on this site' : 'Available on login fields'}</strong>
      {#if activeOrigin}
        <button type="button" disabled={inlineWorking} on:click={toggleSitePause}>{inlineSitePaused ? 'Resume' : 'Pause here'}</button>
      {/if}
    {/if}
    {#if inlineFeedback}<p class="inline-feedback" role="status">{inlineFeedback}</p>{/if}
  </section>

  <details class="shortcuts">
    <summary>Keyboard shortcuts</summary>
    <Shortcuts />
  </details>
  {#if phase.name === 'unavailable'}
    <Diagnostics diagnostic={$popupState.diagnostic} pageDiagnostic={$popupState.pageDiagnostic} />
  {/if}
  <footer>
    <nav aria-label="Help">
      <a href={SESAME_LINKS.support} target="_blank" rel="noopener noreferrer">Support</a>
      <a href={SESAME_LINKS.privacy} target="_blank" rel="noopener noreferrer">Privacy</a>
    </nav>
  </footer>
</main>

<style>
  main { padding: var(--space-4); }
  .page-context { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; margin: 10px 0; padding: 11px; border: 0; border-radius: var(--radius-lg); background: var(--helper-panel); }
  .page-context strong { display: block; overflow-wrap: anywhere; font-size: var(--type-3); font-weight: var(--weight-bold); }
  .page-context p, .inline-access p, .fill-feedback { margin: 2px 0 0; color: var(--text-muted); font-size: var(--type-2); line-height: 1.45; }
  .page-badge { max-width: 84px; padding: 4px 7px; border-radius: var(--radius-pill); color: var(--text-muted); background: var(--helper-field); font-size: var(--type-1); font-weight: var(--weight-bold); text-align: center; }
  .page-context.success .page-badge { color: var(--accent-link); background: var(--tint); }
  .page-context.warning .page-badge { color: var(--warn-text); background: var(--warn-bg); }
  .inline-access { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-2); align-items: center; margin-top: var(--space-4); padding-block: var(--space-3); border-block: 1px solid var(--border); }
  .inline-access strong { font-weight: var(--weight-medium); }
  .inline-access > button { min-width: 62px; border: 0; border-radius: var(--radius-pill); padding: 6px 10px; color: var(--text); background: var(--button-secondary-bg); font-size: var(--type-2); font-weight: var(--weight-medium); cursor: pointer; transition: background-color .16s ease, color .16s ease, transform .1s ease; }
  .inline-access > button:active { transform: scale(.95); }
  .shortcuts { margin-top: var(--space-3); color: var(--text-muted); }
  summary { display: flex; align-items: center; gap: var(--space-2); cursor: pointer; list-style: none; }
  summary::before { content: ''; width: 5px; height: 5px; margin-inline: 3px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); }
  details[open] summary::before { transform: rotate(45deg); }
  .inline-access > button:disabled { cursor: wait; opacity: .6; }
  .inline-access > button:disabled:active { transform: none; }
  .inline-feedback { grid-column: 1 / -1; }
  .generate-controls { display: grid; gap: var(--space-2); }
  .password-format { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); font-size: var(--type-2); color: var(--text-muted); }
  .password-format select { min-height: var(--control-h-sm); border: 1px solid var(--border-input); border-radius: var(--radius-sm); padding: 0 var(--space-2); color: var(--helper-heading); background: var(--helper-panel); font: var(--weight-medium) var(--type-2) var(--font-ui); cursor: pointer; }
  .password-format select:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .generate-button { width: 100%; min-height: var(--control-h-md); border: 1px solid transparent; border-radius: var(--control-radius); padding: 0 var(--control-px-md); color: var(--on-accent); background: var(--accent); font-weight: var(--control-weight); cursor: pointer; box-shadow: var(--button-shadow); transition: var(--control-transition); }
  .generate-button:hover:not(:disabled) { background: var(--accent-hover); }
  .generate-button:active:not(:disabled) { background: var(--accent-active); box-shadow: var(--button-shadow-pressed); transform: var(--control-press); }
  .pending-password { display: grid; gap: 8px; margin-top: 12px; border-top: 1px solid var(--border); padding-top: 12px; }
  .pending-password p { margin: 0; color: var(--text); font-size: var(--type-3); line-height: 1.45; }
  .generate-button:disabled { cursor: wait; opacity: var(--control-disabled); }
  .fill-feedback { overflow-wrap: anywhere; min-height: 15px; margin: 7px 3px 0; }
  footer { margin-top: var(--space-4); }
  footer nav { display: flex; gap: var(--space-3); }
  footer a { color: var(--text-muted); text-underline-offset: 2px; }
  footer a:hover { color: var(--helper-heading); }
  footer a:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--radius-sm); }
</style>
