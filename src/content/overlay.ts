// Closed shadow root; never reads field values or submits.
import { clearLoginTarget, isFillFocus, isLoginTarget } from './field-writer'
import { overlayPlacement } from './overlay-placement'
import { OVERLAY_TOKENS } from './overlay-tokens'
import {
  clearIdentityFillAnchor,
  declaresIdentityField,
  identityFieldForInput,
  identityFieldKeysForTargets,
  identityTargetsInSurface,
  recordIdentityFillAnchor,
} from './identity-fields'
import type { IdentitySurfaceScan } from './identity-fields'
import { cardFieldsForInput } from './card-fields'
import { oneTimeCodeKindForField } from './one-time-code'
import { isRecord } from '../shared/values'
import { isVisibleInput } from '../shared/dom'
import { FILLED } from '../shared/fill-match'
import { lookalikeWarningForResult } from '../shared/lookalike-warning'
import { oneTimeCodeSecondsMessage } from '../shared/one-time-code-copy'
import {
  DEFAULT_MAX_SCAN_DEPTH,
  collectInputs,
  eventTargetInput,
} from './input-scan'
import {
  inspectPasswordSurface,
  classifyPasswordFields,
  visiblePasswordFields,
  type PasswordSurfaceKind,
} from './registration'
import {
  RELEASE_BLOCKED_MESSAGE,
  RELEASE_UNSUPPORTED_MESSAGE,
  createReleaseGate,
  insidePageLayer,
  promptAttached,
  promptOnTop,
} from './release-gate'
import { type CardFieldKey, type IdentityFieldKey, type PasswordStyle } from '../protocol/native'
import { REGISTRATION_CHOICES, registrationChoiceStyle } from '../shared/password-choices'
export { REGISTRATION_CHOICES, registrationChoiceStyle }

const CONFIRMATION_MS = 2_800

const BROWSER_PROPERTY = /^-?[a-z]+(?:-[a-z]+)*$/

function resetsAgainstThePage(): string {
  const properties = Array.from(getComputedStyle(document.documentElement))
    .filter((name) => BROWSER_PROPERTY.test(name))
  return `:host{${properties.map((name) => `${name}:initial !important`).join(';')}}`
}

const HOST_RULES = `
        :host{all:initial;display:none !important;pointer-events:none !important;opacity:1 !important;clip:auto !important;clip-path:none !important;contain:none !important;
          content-visibility:visible !important;outline:0 !important;overflow:visible !important;zoom:1 !important;
          position:fixed !important;right:auto !important;bottom:auto !important;z-index:2147483647 !important;
          width:max-content !important;height:auto !important;min-width:0 !important;min-height:0 !important;
          max-width:none !important;max-height:none !important;padding:0 !important;border:0 !important;
          text-decoration:none !important;list-style:none !important}
        :host(:popover-open){display:block !important}
        :host::backdrop{display:none !important}
        :host::before,:host::after{content:none !important}
        :host::marker{content:none !important}
        ${['target-text', 'search-text'].map((mark) => `*::${mark}{all:initial;color:currentColor;-webkit-text-fill-color:currentColor}`).join('')}`

const PROMPT_RULES = `
        .card{all:initial;visibility:inherit;pointer-events:auto;user-select:none;direction:ltr;
          box-sizing:border-box;display:flex;flex:none;flex-wrap:wrap;width:max-content;max-width:calc(100vw - 16px);align-items:center;gap:6px;
          border:1px solid transparent;padding:5px;font-family:system-ui,sans-serif;font-size:var(--type-3);line-height:1.2;
          background:var(--surface);color:var(--text);border-radius:15px;box-shadow:var(--shadow-pop)}
        .card:has(.status:not(:empty)){max-width:calc(100vw - 32px)}
        .mark{display:inline-grid;place-items:center;width:30px;height:32px;flex:0 0 30px;color:var(--accent-link)}
        .mark svg{display:block;width:32px;height:32px}
        button,select{font:inherit;box-sizing:border-box;min-height:32px;margin:0;border:1px solid transparent;border-radius:9px;padding:0 11px 1px;
          background-color:var(--soft);color:var(--text);cursor:pointer;font-weight:var(--weight-bold);white-space:nowrap;
          transition:background-color var(--t-fast) ease,color var(--t-fast) ease,transform var(--t-mid) var(--ease-out)}
        [hidden]{display:none}
        .fill{background-color:var(--gold);color:var(--gold-ink)}
        .fill:hover{background-color:var(--gold-hover)}
        .fill:active:not(:disabled){background-color:var(--gold-press)}
        :is(.identity,.choice,.code):hover:not(:disabled){background-color:var(--soft-hover)}
        :is(.identity,.choice,.code):active:not(:disabled){background-color:var(--soft-press)}
        button:active:not(:disabled){transform:scale(.98);transition-duration:var(--t-press)}
        :is(.fill,.identity,.choice,.code):disabled{background-color:var(--off);color:var(--off-ink);cursor:default}
        .choice{appearance:none;padding-right:27px;font-weight:var(--weight-medium);
          background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);
          background-position:right 15px center,right 11px center;background-size:4px 4px;background-repeat:no-repeat}
        .choice option{background-color:var(--surface);color:var(--text)}
        .card:has(.choice:not([hidden])){width:344px}
        .card:has(.choice:not([hidden])) .fill{flex:1;white-space:normal}
        .card:has(.choice:not([hidden])) :is(.choice,.identity){flex:1 1 auto}
        .card:has(.choice:not([hidden])) .status:not(:empty){flex:1 0 100%;max-width:none}
        .status{min-width:0;max-width:220px;overflow-wrap:anywhere;padding-inline:4px;color:var(--text-2);font-size:var(--type-2);line-height:1.35}
        .status:empty{position:absolute;padding:0}
        @media (max-width:480px){
          .card:has(.status:not(:empty,.complete)) .status{order:1;flex:1 0 100%;max-width:none;padding-bottom:3px}
          .card:has(.status:not(:empty,.complete)) .close{margin-left:auto}
        }
        .status.complete{font-size:var(--type-3);font-weight:var(--weight-bold);color:var(--stage-ink)}
        .status.complete::before{content:'';display:inline-block;width:5px;height:10px;margin:0 11px 1px 3px;
          border:solid var(--gold);border-width:0 2px 2px 0;transform:rotate(45deg)}
        .card:has(.complete) .mark,.card:has(.complete) .close{display:none}
        .card:has(.complete){min-height:44px;padding:0 15px 0 13px;background:var(--stage)}
        .card button:focus-visible,.choice:focus-visible{outline:2px solid var(--focus-ring);outline-offset:2px}
        .close{display:inline-grid;place-items:center;width:28px;min-height:28px;height:28px;border-radius:8px;padding:0 0 1px;
          background-color:transparent;color:var(--text-muted);font-size:18px;font-weight:400;line-height:1}
        .close:hover{background-color:var(--control-active);color:var(--text)}`

const MOTION_RULES = `
        @media (prefers-reduced-motion:no-preference){
          .card{animation:arrive var(--t-mid) var(--ease-out)}
          .card:has(.complete){animation:arrive var(--t-mid) var(--ease-out),confirmation ${CONFIRMATION_MS}ms ease both}
          .status.complete::before{animation:checkmark .32s var(--glide) .08s backwards}
        }
        @keyframes arrive{from{transform:translateY(-6px)}}
        @keyframes confirmation{
          0%{opacity:0;transform:scale(.94)}
          6%,92%{opacity:1;transform:scale(1)}
          100%{opacity:0;transform:translateY(-3px)}
        }
        @keyframes checkmark{
          from{opacity:0;transform:rotate(45deg) scale(.4)}
          to{opacity:1;transform:rotate(45deg) scale(1)}
        }`

function withValues(rules: string, values: Record<string, string>): string {
  return rules.replace(/var\(--([a-z0-9-]+)\)/g, (_, name: string) => values[name] ?? '')
}

export const OVERLAY_CSS = [
  HOST_RULES,
  withValues(PROMPT_RULES, OVERLAY_TOKENS.light),
  `@media (prefers-color-scheme:dark){${withValues(PROMPT_RULES, OVERLAY_TOKENS.dark)}}`,
  withValues(MOTION_RULES, OVERLAY_TOKENS.light),
].join('\n')

export interface OverlayOptions {
  onFillRequest(): Promise<unknown> | unknown
  onConnectionCheck(force?: boolean): Promise<unknown> | unknown
  onOpenDesktop(): Promise<unknown> | unknown
  onFillIdentityRequest(): Promise<unknown> | unknown
  onFillCardRequest(): Promise<unknown> | unknown
  onFillOneTimeCodeRequest(): Promise<unknown> | unknown
  onCreatePasswordRequest?(style: PasswordStyle): Promise<unknown> | unknown
}

const CAPABILITY_TTL_MS = 15_000
const MAX_OBSERVED_SHADOW_ROOTS = 64

export type OverlayKind = 'login' | 'username' | 'registration' | 'identity' | 'card' | 'code'

export interface OverlayPlan {
  kind: OverlayKind
  cardFields: CardFieldKey[]
  identityFields: IdentityFieldKey[]
}

export interface SafeAnchor {
  field: HTMLInputElement
  plan: OverlayPlan
}

function overlayPlan(field: HTMLInputElement): OverlayPlan | null {
  const signInField = isLoginField(field)
  const identityField = identityFieldForInput(field) !== undefined
  const cardFields = cardAnchorFields(field, signInField)
  const codeKind = oneTimeCodeKindForField(field)
  if (!signInField && !identityField) {
    if (cardFields.length > 0) return { kind: 'card', cardFields, identityFields: [] }
    return codeKind ? { kind: 'code', cardFields, identityFields: [] } : null
  }

  const scan = identityField ? identityTargetsInSurface(field) : null
  const passwordSurface = passwordSurfaceForAnchor(field, scan)
  const signInKind =
    signInField && (passwordSurface === 'login' || passwordSurface === 'registration')
      ? passwordSurface
      : signInField && passwordSurface === 'none' && isSafeUsernameOnlyAnchor(field)
        ? 'username'
        : null

  if (signInKind === 'login') return { kind: 'login', cardFields, identityFields: [] }
  if (signInKind === 'registration') {
    const identityFields = identityFieldKeysForTargets((scan ?? identityTargetsInSurface(field)).targets)
    return { kind: 'registration', cardFields, identityFields }
  }
  if (signInKind === 'username') {
    const identityFields = scan ? identityFieldKeysForTargets(scan.targets) : []
    const identityMode = identityFields.length > 1 && formOf(field) !== null
    if (identityMode) return { kind: 'identity', cardFields, identityFields }
    return { kind: 'username', cardFields, identityFields }
  }

  const identityFields =
    passwordSurface === 'none' && cardFields.length === 0 && !codeKind && scan
      ? identityFieldKeysForTargets(scan.targets)
      : []
  const identityMode =
    identityFields.length > 1 ||
    (identityFields.length === 1 && declaresIdentityField(field))
  if (identityMode) return { kind: 'identity', cardFields, identityFields }
  if (cardFields.length > 0) return { kind: 'card', cardFields, identityFields }
  if (codeKind) return { kind: 'code', cardFields, identityFields }
  return null
}

function passwordSurfaceForAnchor(
  field: HTMLInputElement,
  scan: IdentitySurfaceScan | null,
): PasswordSurfaceKind {
  const form = formOf(field)
  if (form) {
    return classifyPasswordFields(visiblePasswordFields().filter((password) => password.form === form))
  }
  if (!scan) return inspectPasswordSurface()
  const root = scan.root
  if (root) {
    const inside = visiblePasswordFields().filter((password) => surfaceContains(root, password))
    if (inside.length > 0) return classifyPasswordFields(inside)
  }
  const owner = field.parentElement
  const nearby = owner
    ? visiblePasswordFields().filter((password) => owner.contains(password))
    : []
  return nearby.length > 0 ? classifyPasswordFields(nearby) : 'none'
}

function formOf(field: HTMLInputElement): HTMLFormElement | null {
  return field.form ?? field.closest('form')
}

function surfaceContains(root: Element | Document | ShadowRoot, element: Element): boolean {
  return root instanceof Element ? root.contains(element) : element.getRootNode() === root
}

let sharedHostId: string | undefined

type OverlayGlobal = typeof globalThis & {
  sesameOverlayPresentStatus?: (text: string, complete?: boolean) => boolean
}

export function overlayHost(): HTMLDivElement | null {
  return sharedHostId ? (document.getElementById(sharedHostId) as HTMLDivElement | null) : null
}

export function showFillStatus(result: unknown): boolean {
  const present = (globalThis as OverlayGlobal).sesameOverlayPresentStatus
  if (typeof present !== 'function') return false
  const surface = recordString(result, 'surface')
  const text = surface === 'totp'
    ? oneTimeCodeMessage(result)
    : surface === 'create'
      ? createMessage(result)
      : surface === 'change'
        ? changeMessage(result)
        : fillMessage(result)
  return loginFilled(result) ? present(text, true) : present(text)
}

function ensureHostId(): string {
  sharedHostId ??= `sesame-overlay-${crypto.randomUUID()}`
  return sharedHostId
}

interface PromptPosition {
  center: number
  above: boolean
}

function promptPosition(anchor: HTMLInputElement, trigger: Element): PromptPosition {
  const field = anchor.getBoundingClientRect()
  const prompt = trigger.getBoundingClientRect()
  return { center: prompt.left + prompt.width / 2 - field.left, above: prompt.top < field.top }
}

export function attachInlineButton(options: OverlayOptions): () => void {
  let stopped = false
  let host: HTMLDivElement | null = null
  let card: HTMLDivElement | null = null
  let place: HTMLStyleElement | null = null
  let spot = { top: 0, left: 0 }
  let button: HTMLButtonElement | null = null
  let identityButton: HTMLButtonElement | null = null
  let status: HTMLSpanElement | null = null
  let anchorField: HTMLInputElement | null = null
  let dismissedField: HTMLInputElement | null = null
  let registrationMode = false
  let identityMode = false
  let shownKind: OverlayKind | null = null
  let identityFieldsAvailable: IdentityFieldKey[] = []
  let presentation = 0
  let choice: HTMLSelectElement | null = null
  let choiceValue: string = REGISTRATION_CHOICES[0][0]
  let cardButton: HTMLButtonElement | null = null
  let cardFieldsAvailable: CardFieldKey[] = []
  let cardMode = false
  let codeButton: HTMLButtonElement | null = null
  let codeMode = false
  let filling = false
  let capability: unknown
  let capabilityAt = 0
  let confirmation: { timer: ReturnType<typeof setTimeout>; position: PromptPosition } | undefined
  let connectionRefreshTimer: ReturnType<typeof setTimeout> | undefined
  let clipped = false
  let hiddenForSpace = false
  let layoutFrame: number | undefined
  let lastBounds: DOMRect | undefined
  let layoutChanged = false
  let arrange: ((signUp: boolean) => void) | undefined
  let arrangedForSignUp = false
  const sizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(positionOverlay)
  const fieldObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
    const entry = entries[entries.length - 1]
    if (!entry || entry.target !== anchorField) return
    clipped = !entry.isIntersecting
    positionOverlay()
  })
  const releaseGate = createReleaseGate(renderState)
  let releasing = false

  function ensureOverlay() {
    if (host) return
    const hostId = ensureHostId()
    document.getElementById(hostId)?.remove()
    host = document.createElement('div')
    host.id = hostId
    const shadow = host.attachShadow({ mode: 'closed' })
    // Built from DOM nodes, never parsed from a string.
    const style = document.createElement('style')
    style.textContent = `${resetsAgainstThePage()}${OVERLAY_CSS}`
    place = document.createElement('style')
    shadow.append(style, place)

    const surface = document.createElement('div')
    surface.className = 'card'
    card = surface

    const mark = document.createElement('span')
    mark.className = 'mark'
    mark.setAttribute('aria-hidden', 'true')
    const svgNamespace = 'http://www.w3.org/2000/svg'
    const icon = document.createElementNS(svgNamespace, 'svg')
    icon.setAttribute('viewBox', '0 0 512 512')
    const keyhole = document.createElementNS(svgNamespace, 'path')
    keyhole.setAttribute('d', 'M256 119C302 119 339 156 339 202C339 233 322 260 296 274L327 367C330 378 323 387 312 387H200C189 387 182 378 185 367L216 274C190 260 173 233 173 202C173 156 210 119 256 119Z')
    keyhole.setAttribute('fill', 'currentColor')
    icon.append(keyhole)
    mark.append(icon)

    const fill = document.createElement('button')
    fill.className = 'fill'
    fill.type = 'button'
    fill.textContent = 'Fill with Sesame'

    const identityFill = document.createElement('button')
    identityFill.className = 'identity'
    identityFill.type = 'button'
    identityFill.hidden = true
    identityFill.textContent = 'Fill identity'

    const cardFill = document.createElement('button')
    cardFill.className = 'fill'
    cardFill.type = 'button'
    cardFill.hidden = true
    cardFill.textContent = 'Fill card'

    const codeFill = document.createElement('button')
    codeFill.className = 'code'
    codeFill.type = 'button'
    codeFill.hidden = true
    codeFill.textContent = 'Fill code'

    const generate = document.createElement('select')
    generate.className = 'choice'
    generate.hidden = true
    generate.setAttribute('aria-label', 'Password format')
    for (const [value, label] of REGISTRATION_CHOICES) {
      const option = document.createElement('option')
      option.value = value
      option.textContent = label
      generate.append(option)
    }
    generate.value = choiceValue

    const statusNode = document.createElement('span')
    statusNode.className = 'status'
    statusNode.setAttribute('role', 'status')

    const close = document.createElement('button')
    close.className = 'close'
    close.type = 'button'
    close.title = 'Dismiss'
    close.setAttribute('aria-label', 'Dismiss')
    close.textContent = '×'

    arrange = (signUp) => {
      arrangedForSignUp = signUp
      surface.append(...(signUp
        ? [mark, fill, close, generate, identityFill, cardFill, codeFill, statusNode]
        : [mark, fill, identityFill, cardFill, codeFill, generate, statusNode, close]))
    }
    arrange(registrationMode)
    shadow.append(surface)

    button = fill
    identityButton = identityFill
    cardButton = cardFill
    codeButton = codeFill
    choice = generate
    status = statusNode
    ;(globalThis as OverlayGlobal).sesameOverlayPresentStatus = presentRelayedStatus
    surface.addEventListener('pointerdown', releaseGate.press)
    surface.addEventListener('mousedown', preventFieldBlur)
    fill.addEventListener('click', onFillClick)
    identityFill.addEventListener('click', onFillIdentityClick)
    cardFill.addEventListener('click', onFillCardClick)
    codeFill.addEventListener('click', onFillCodeClick)
    generate.addEventListener('change', onChoiceChange)
    close.addEventListener('click', dismiss)
    raiseOverlay()
    releaseGate.observe(host, surface)
  }

  function raiseOverlay() {
    if (!host || !card || promptOnTop(host, card)) return
    const standing = overlayHost()
    if (standing && standing !== host) return
    try {
      if (host.popover !== 'manual') host.popover = 'manual'
      if (!promptAttached(host, card)) document.documentElement.append(host)
      host.showPopover()
    } catch {
      releaseGate.invalidate()
    }
  }

  function lowerOverlay() {
    try {
      host?.hidePopover()
    } catch {
      host?.remove()
    }
  }

  function preventFieldBlur(event: MouseEvent) {
    if (event.target instanceof HTMLSelectElement) return
    event.preventDefault()
  }

  function onChoiceChange() {
    if (choice) choiceValue = choice.value
  }

  function resetConfirmation() {
    presentation += 1
    clearLoginTarget()
    if (!confirmation) return
    clearTimeout(confirmation.timer)
    confirmation = undefined
    status?.classList.remove('complete')
    if (card) card.style.pointerEvents = ''
    releaseGate.rearm()
  }

  function isLoginPrompt() {
    return shownKind === 'login' || shownKind === 'username'
  }

  function presentRelayedStatus(text: string, complete = false) {
    if (complete && (!isLoginPrompt() || !anchorField || !isLoginTarget(anchorField))) return false
    return presentStatus(text, complete)
  }

  function presentStatus(text: string, complete = false, position?: PromptPosition) {
    if (!host || !card || !status || !anchorField || host !== overlayHost() || !promptOnTop(host, card)) return false
    resetConfirmation()
    if (complete) {
      confirmation = {
        timer: setTimeout(dismiss, CONFIRMATION_MS),
        position: position ?? promptPosition(anchorField, host),
      }
      card.style.pointerEvents = 'none'
      status.classList.add('complete')
    }
    status.textContent = text
    renderState()
    positionOverlay()
    return !hiddenForSpace
  }

  function showOverlay(anchor: SafeAnchor) {
    if (anchor.field === dismissedField) return
    resetConfirmation()
    const plan = anchor.plan
    ensureOverlay()
    if (anchor.field !== anchorField && host) {
      clipped = false
      fieldObserver?.disconnect()
      fieldObserver?.observe(anchor.field)
      sizeObserver?.disconnect()
      sizeObserver?.observe(host)
      sizeObserver?.observe(anchor.field)
      if (anchor.field.form) sizeObserver?.observe(anchor.field.form)
    }
    anchorField = anchor.field
    shownKind = plan.kind
    cardMode = plan.kind === 'card'
    codeMode = plan.kind === 'code'
    identityMode = plan.kind === 'identity'
    cardFieldsAvailable = plan.cardFields
    registrationMode = plan.kind === 'registration'
    if (registrationMode !== arrangedForSignUp) arrange?.(registrationMode)
    identityFieldsAvailable = plan.identityFields
    if (status) status.textContent = ''
    raiseOverlay()
    releaseGate.rearm()
    renderState()
    positionOverlay()
    trackAnchor()
    void refreshCapability()
  }

  function stopTracking() {
    if (layoutFrame !== undefined) window.cancelAnimationFrame(layoutFrame)
    layoutFrame = undefined
    lastBounds = undefined
    layoutChanged = false
  }

  function hideOverlay() {
    stopTracking()
    resetConfirmation()
    fieldObserver?.disconnect()
    sizeObserver?.disconnect()
    lowerOverlay()
    if (connectionRefreshTimer !== undefined) {
      clearTimeout(connectionRefreshTimer)
      connectionRefreshTimer = undefined
    }
    anchorField = null
    shownKind = null
    identityMode = false
    codeMode = false
    releaseGate.rearm()
  }

  function dismiss() {
    dismissedField = confirmation ? focusedInput() ?? anchorField : anchorField
    hideOverlay()
  }

  function schedulePosition() {
    layoutChanged = true
  }

  function trackAnchor() {
    if (!anchorField || stopped || layoutFrame !== undefined) return
    layoutFrame = window.requestAnimationFrame(() => {
      layoutFrame = undefined
      if (!anchorField || stopped) return
      raiseOverlay()
      const bounds = anchorField.getBoundingClientRect()
      if (layoutChanged || bounds.x !== lastBounds?.x || bounds.y !== lastBounds?.y) {
        layoutChanged = false
        lastBounds = bounds
        positionOverlay()
      }
      trackAnchor()
    })
  }

  function positionOverlay() {
    if (!host || !place || !anchorField || stopped) return
    const point = clipped ? undefined : overlayPlacement(anchorField, host, confirmation?.position)
    const hide = point === undefined
    if (hiddenForSpace !== hide) {
      hiddenForSpace = hide
      releaseGate.invalidate()
    }
    spot = point ?? spot
    const rule = `:host{top:${spot.top}px !important;left:${spot.left}px !important;visibility:${hide ? 'hidden' : 'visible'} !important}`
    if (place.textContent !== rule) place.textContent = rule
  }

  function actionLabel(readyLabel: string, lockedLabel: string, offlineLabel: string): string {
    const state = recordString(capability, 'state')
    if (state === 'desktop-locked') return lockedLabel
    if (state === 'desktop-offline') return offlineLabel
    return readyLabel
  }

  function waitingStatus(): string {
    const state = recordString(capability, 'state')
    if (state === 'desktop-offline') return 'Opening Sesame…'
    if (state === 'desktop-locked') return 'Unlock Sesame…'
    return ''
  }

  function renderState() {
    if (!button) return
    if (confirmation) {
      for (const control of [button, identityButton, cardButton, codeButton, choice]) {
        if (control) control.hidden = true
      }
      return
    }
    const blocked = !releaseGate.isOpen()
    if (!releaseGate.supported && status && status.textContent === '') {
      status.textContent = RELEASE_UNSUPPORTED_MESSAGE
    }
    if (cardButton) {
      cardButton.hidden = !(cardMode && cardFieldsAvailable.length > 0)
      cardButton.disabled = filling || blocked
      cardButton.textContent = filling
        ? 'Filling…'
        : actionLabel('Fill card', 'Unlock Sesame to fill card', 'Open Sesame to fill card')
    }
    if (codeButton) {
      codeButton.hidden = !codeMode
      codeButton.disabled = filling || blocked
      codeButton.textContent = filling
        ? 'Filling…'
        : actionLabel('Fill code', 'Unlock Sesame to fill code', 'Open Sesame to fill code')
    }
    if (cardMode || codeMode) {
      button.hidden = true
      button.disabled = filling || blocked
      if (identityButton) {
        identityButton.className = 'identity'
        identityButton.hidden = true
      }
      if (choice) choice.hidden = true
      return
    }
    if (identityMode) {
      button.hidden = true
      button.disabled = filling || blocked
      if (choice) choice.hidden = true
      if (identityButton) {
        identityButton.className = 'fill'
        identityButton.hidden = false
        identityButton.disabled = filling || blocked
        identityButton.textContent = filling
          ? 'Filling…'
          : actionLabel('Fill identity', 'Unlock Sesame to fill identity', 'Open Sesame to fill identity')
      }
      return
    }
    button.hidden = false
    if (choice) {
      choice.hidden = !registrationMode
      choice.disabled = filling
    }
    if (identityButton) {
      identityButton.className = 'identity'
      identityButton.hidden = identityFieldsAvailable.length === 0
      identityButton.disabled = filling || blocked
      identityButton.textContent = filling
        ? 'Filling…'
        : actionLabel('Fill identity', 'Unlock Sesame to fill identity', 'Open Sesame to fill identity')
    }
    if (filling) {
      button.textContent = registrationMode ? 'Creating…' : 'Filling…'
      button.disabled = true
      return
    }
    button.disabled = blocked
    if (registrationMode) {
      button.textContent = actionLabel(
        'Create password with Sesame',
        'Unlock and create password',
        'Open Sesame and create password',
      )
      return
    }
    const state = recordString(capability, 'state')
    button.textContent =
      state === 'desktop-locked'
        ? 'Unlock Sesame to fill'
        : state === 'desktop-offline'
          ? 'Open Sesame to fill'
          : state === 'unavailable'
            ? 'Open Sesame'
            : 'Fill with Sesame'
  }

  async function refreshCapability(force = false) {
    if (!force && capability && Date.now() - capabilityAt < CAPABILITY_TTL_MS) {
      renderState()
      return
    }
    try {
      capability = await options.onConnectionCheck(force)
      capabilityAt = Date.now()
    } catch {
      capability = undefined
    }
    renderState()
  }

  async function refuseRelease(event: MouseEvent): Promise<boolean> {
    if (releasing || hiddenForSpace) return true
    if (releaseGate.allowsClick(event)) {
      releasing = true
      let visible = false
      try {
        visible = await releaseGate.confirmFresh()
      } finally {
        releasing = false
      }
      if (visible && !hiddenForSpace) return false
    }
    if (status) status.textContent = RELEASE_BLOCKED_MESSAGE
    releaseGate.invalidate()
    renderState()
    return true
  }

  async function onFillClick(event: MouseEvent) {
    if (filling || confirmation || !anchorField) return
    if (await refuseRelease(event)) return
    if (filling || confirmation || !anchorField) return
    const started = presentation
    const position = host ? promptPosition(anchorField, host) : undefined
    filling = true
    renderState()
    if (status) status.textContent = waitingStatus()
    try {
      if (registrationMode) {
        const result = await options.onCreatePasswordRequest?.(registrationChoiceStyle(choiceValue))
        if (status) status.textContent = createMessage(result)
        capability = undefined
        capabilityAt = 0
        void refreshCapability(true)
      } else {
        const result = await options.onFillRequest()
        capability = undefined
        capabilityAt = 0
        const complete = loginFilled(result)
        if (started !== presentation && complete) return
        presentStatus(fillMessage(result), complete, position)
        if (!complete) void refreshCapability(true)
      }
    } catch {
      if (started === presentation) presentStatus('Sesame could not fill this form.', false)
    } finally {
      filling = false
      renderState()
      positionOverlay()
    }
  }

  async function onFillCardClick(event: MouseEvent) {
    await runFillRequest(event, options.onFillCardRequest, cardFillMessage, true)
  }

  async function onFillCodeClick(event: MouseEvent) {
    await runFillRequest(event, options.onFillOneTimeCodeRequest, oneTimeCodeMessage, true)
  }

  async function onFillIdentityClick(event: MouseEvent) {
    await runFillRequest(
      event,
      options.onFillIdentityRequest,
      identityFillMessage,
      identityMode,
      () => {
        if (anchorField) recordIdentityFillAnchor(anchorField)
      },
    )
  }

  async function runFillRequest(
    event: MouseEvent,
    request: () => unknown,
    message: (result: unknown) => string,
    hideOnSuccess: boolean,
    beforeRequest?: () => void,
  ) {
    if (filling || confirmation || !anchorField) return
    if (await refuseRelease(event)) return
    if (filling || confirmation || !anchorField) return
    const started = presentation
    const position = host ? promptPosition(anchorField, host) : undefined
    filling = true
    renderState()
    if (status) status.textContent = waitingStatus()
    try {
      beforeRequest?.()
      const result = await request()
      capability = undefined
      capabilityAt = 0
      if (started !== presentation) return
      const complete = hideOnSuccess && isRecord(result) && result.ok === true
      presentStatus(message(result), complete, position)
      if (!complete) void refreshCapability(true)
    } catch {
      if (started === presentation) presentStatus('Sesame could not fill this form.', false)
    } finally {
      clearIdentityFillAnchor()
      filling = false
      renderState()
      positionOverlay()
    }
  }

  function refreshFocusedField() {
    if (stopped) return
    if (anchorField) {
      const safeAnchor = findSafeAnchor(anchorField)
      if (safeAnchor) {
        if (safeAnchor.plan.kind !== shownKind
          || !sameFields(safeAnchor.plan.identityFields, identityFieldsAvailable)) {
          showOverlay(safeAnchor)
        } else {
          positionOverlay()
        }
        return
      }
      hideOverlay()
    }
    const active = focusedInput()
    if (active) {
      const safeAnchor = findSafeAnchor(active)
      if (safeAnchor) showOverlay(safeAnchor)
    }
  }

  function onFocusIn(event: FocusEvent) {
    const target = eventTargetInput(event)
    if (!target) return
    if (filling && isFillFocus(target)) return
    if (target !== dismissedField) dismissedField = null
    observePageRoots()
    showForField(target)
  }

  function onInput(event: Event) {
    if (!event.isTrusted) return
    const target = eventTargetInput(event)
    if (!target || (!confirmation && !isLoginTarget(target)) || target !== focusedInput()) return
    showForField(target)
  }

  function showForField(target: HTMLInputElement) {
    const safeAnchor = findSafeAnchor(target)
    if (safeAnchor) showOverlay(safeAnchor)
    else hideOverlay()
  }

  function onFocusOut() {
    setTimeout(() => {
      if (!host || document.activeElement === host) return
      const active = focusedInput()
      if (!active || !findSafeAnchor(active)) hideOverlay()
    }, 150)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && anchorField) dismiss()
  }

  const pageObserver = new MutationObserver((records) => {
    if (
      records.some(
        (record) => record.type === 'childList' || record.target instanceof HTMLInputElement,
      )
    ) {
      if (records.some((record) => record.type === 'childList')) observePageRoots()
      refreshFocusedField()
    } else if (records.some(record => record.target !== host)) {
      schedulePosition()
    }
  })
  const observedRoots = new WeakSet<Node>()
  let observedShadowRoots = 0

  function observeRoot(root: Node) {
    if (observedRoots.has(root)) return
    observedRoots.add(root)
    pageObserver.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'type',
        'disabled',
        'readonly',
        'hidden',
        'style',
        'class',
        'autocomplete',
        'name',
        'id',
      ],
    })
  }

  function observePageRoots() {
    observeRoot(document.documentElement)
    for (const root of collectInputs(document).shadowRoots) {
      if (observedRoots.has(root)) continue
      if (observedShadowRoots >= MAX_OBSERVED_SHADOW_ROOTS) return
      observedShadowRoots += 1
      observeRoot(root)
    }
  }

  observePageRoots()
  document.addEventListener('focusin', onFocusIn, true)
  document.addEventListener('input', onInput, true)
  document.addEventListener('focusout', onFocusOut, true)
  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('fullscreenchange', refreshFocusedField, true)
  window.addEventListener('resize', schedulePosition)
  window.addEventListener('scroll', schedulePosition, true)
  window.visualViewport?.addEventListener('resize', schedulePosition)
  window.visualViewport?.addEventListener('scroll', schedulePosition)
  refreshFocusedField()

  return () => {
    stopped = true
    stopTracking()
    sizeObserver?.disconnect()
    fieldObserver?.disconnect()
    pageObserver.disconnect()
    document.removeEventListener('focusin', onFocusIn, true)
    document.removeEventListener('input', onInput, true)
    document.removeEventListener('focusout', onFocusOut, true)
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('fullscreenchange', refreshFocusedField, true)
    window.removeEventListener('resize', schedulePosition)
    window.removeEventListener('scroll', schedulePosition, true)
    window.visualViewport?.removeEventListener('resize', schedulePosition)
    window.visualViewport?.removeEventListener('scroll', schedulePosition)
    resetConfirmation()
    if (connectionRefreshTimer !== undefined) clearTimeout(connectionRefreshTimer)
    releaseGate.destroy()
    if ((globalThis as OverlayGlobal).sesameOverlayPresentStatus === presentRelayedStatus) {
      ;(globalThis as OverlayGlobal).sesameOverlayPresentStatus = undefined
    }
    host?.remove()
    host = null
    card = null
    place = null
    button = null
    identityButton = null
    cardButton = null
    cardMode = false
    cardFieldsAvailable = []
    identityMode = false
    identityFieldsAvailable = []
    shownKind = null
    codeButton = null
    codeMode = false
    choice = null
    status = null
    anchorField = null
  }
}

function focusedInput(): HTMLInputElement | null {
  let active: Element | null = document.activeElement
  let depth = 0
  while (active && depth < DEFAULT_MAX_SCAN_DEPTH) {
    const root = active.shadowRoot
    if (!root?.activeElement) break
    active = root.activeElement
    depth += 1
  }
  return active instanceof HTMLInputElement ? active : null
}

export function findSafeAnchor(field: HTMLInputElement): SafeAnchor | null {
  if (collectInputs(document).truncated) return null
  if (!isVisibleInput(field) || insidePageLayer(field)) return null
  const plan = overlayPlan(field)
  if (!plan) return null
  if (plan.kind !== 'login' && plan.kind !== 'registration') return { field, plan }
  const passwords = visiblePasswordFields()
  if (passwords.length === 0) return null
  const passwordOwner = ownerOf(passwords[0])
  if (passwords.some((candidate) => ownerOf(candidate) !== passwordOwner)) return null
  if (field.type === 'password') {
    return passwords.includes(field) ? { field, plan } : null
  }
  return ownerOf(field) === passwordOwner ? { field, plan } : null
}

function isSafeUsernameOnlyAnchor(field: HTMLInputElement): boolean {
  if (field.type === 'password') return false
  const scan = collectInputs(document)
  if (scan.truncated) return false
  const inputs = scan.inputs.filter((input) => isVisibleInput(input))
  const candidates = inputs.filter(
    (candidate) => candidate.type !== 'password' && isLoginField(candidate),
  )
  if (candidates.length !== 1 || candidates[0] !== field) return false
  const autocomplete = String(field.autocomplete).toLowerCase().split(/\s+/)
  const explicit =
    field.type === 'email' || autocomplete.includes('username') || autocomplete.includes('email')
  if (!explicit) return false
  const surface = field.form ?? field.parentElement
  const controls = surface
    ? Array.from(
        surface.querySelectorAll<HTMLElement>('button, input[type="submit"], input[type="button"]'),
      )
    : []
  const hint = [surface, field, ...controls]
    .map((element) => {
      if (!element) return ''
      const named = element as HTMLElement & { name?: string }
      return `${named.name ?? ''} ${element.id} ${element.className} ${element.getAttribute('aria-label') ?? ''} ${element.getAttribute('title') ?? ''} ${element === field ? '' : (element.textContent ?? '')}`
    })
    .join(' ')
    .toLowerCase()
  if (/sign[\s_-]?up|register|create[\s_-]?(?:account|password)|reset|forgot/.test(hint))
    return false
  return /log[\s_-]?in|sign[\s_-]?in|authenticate|account|identifier|session|continue|next/.test(
    hint,
  )
}

function isLoginField(field: HTMLInputElement): boolean {
  const type = String(field.type).toLowerCase()
  if (type === 'password') return true
  if (!['email', 'text', 'tel'].includes(type)) return false
  const autocomplete = String(field.autocomplete).toLowerCase()
  const hint = `${field.name} ${field.id}`.toLowerCase()
  return (
    autocomplete === 'username' ||
    autocomplete === 'email' ||
    type === 'email' ||
    /user|login|email|account|identifier/.test(hint)
  )
}

function ownerOf(field: HTMLInputElement): Element {
  return field.form ?? field.parentElement ?? field
}

function loginFilled(result: unknown): boolean {
  const surface = recordString(result, 'surface')
  return (!surface || surface === 'login') && recordString(result, 'state') === 'filled' && !recordString(result, 'code')
}

export function fillMessage(result: unknown): string {
  const lookalike = lookalikeWarningForResult(result)
  if (lookalike) return lookalike
  if (loginFilled(result)) return FILLED
  const code = recordString(result, 'code') || recordString(result, 'reason')
  if (code === 'cancelled') return 'Fill cancelled.'
  if (code === 'password-limit-too-short') return "This site's password limit is too short."
  if (code === 'origin-mismatch' || code === 'no-match') return 'No matching login for this site.'
  if (code === 'protocol-mismatch') return 'Update Sesame to fill this login.'
  if (code === 'vault-locked' || code === 'locked') return 'Unlock Sesame, then try again.'
  if (code === 'desktop-unavailable' || code === 'host-not-found')
    return 'Open Sesame, then try again.'
  if (/approval-declined/.test(code)) return 'Fill declined.'
  if (/approval-unavailable|approval-timeout|stale-request/.test(code))
    return 'Approval expired. Try again.'
  if (/host-disconnected|host-exited|host-communication-failed|timeout/.test(code)) {
    return 'Desktop disconnected. Reopen Sesame.'
  }
  if (/page-changed|stale-document/.test(code)) return 'The page changed. Try filling again.'
  if (code === 'field-write-failed')
    return 'Site blocked the fill. Nothing was submitted.'
  if (/signup|password-change|multiple|no-fields/.test(code))
    return 'Sesame cannot fill this form.'
  return 'Sesame could not fill this form.'
}

export function cardAnchorFields(field: HTMLInputElement, isSignInField: boolean): CardFieldKey[] {
  return isSignInField ? [] : cardFieldsForInput(field)
}

export function cardFillMessage(result: unknown): string {
  if (!isRecord(result)) return 'Sesame could not fill this form.'
  if (result.ok === true) {
    const count = Array.isArray(result.filledFields) ? result.filledFields.length : 0
    return count === 1 ? 'Filled one card field.' : `Filled ${count} card fields.`
  }
  const code = recordString(result, 'code')
  if (code === 'no-fields') return 'No card fields to fill on this form.'
  if (code === 'untrusted-frame') return 'Sesame does not fill a card in this embedded frame.'
  if (code === 'insecure-page') return 'Sesame only fills a card on an https page.'
  if (code === 'card-suggestions-disabled') return 'Card suggestions are disabled in the extension settings.'
  if (code === 'no-match') return 'Add a card in Sesame.'
  if (code === 'vault-locked' || code === 'locked') return 'Unlock Sesame, then try again.'
  if (code === 'desktop-unavailable' || code === 'host-not-found') return 'Open Sesame, then try again.'
  if (code === 'approval-declined' || code === 'cancelled') return 'Card fill was declined.'
  if (code === 'approval-timeout' || code === 'approval-unavailable' || code === 'stale-request') {
    return 'Approval expired. Try again.'
  }
  if (code === 'host-disconnected' || code === 'host-exited' || code === 'host-communication-failed' || code === 'timeout') {
    return 'Desktop disconnected. Reopen Sesame.'
  }
  if (code === 'protocol-mismatch') return 'Update Sesame to fill this card.'
  if (code === 'fill-in-progress') return 'Sesame is busy. Try again shortly.'
  if (code === 'page-changed' || code === 'stale-document') return 'Page changed. Nothing was filled.'
  if (code === 'field-write-failed') return 'Site blocked the fill. Nothing was submitted.'
  return 'Sesame could not fill this form.'
}

export function oneTimeCodeMessage(result: unknown): string {
  const remainingSeconds = isRecord(result) && result.ok === true && typeof result.remainingSeconds === 'number'
    ? result.remainingSeconds
    : 0
  const secondsMessage = oneTimeCodeSecondsMessage(remainingSeconds)
  if (secondsMessage) return secondsMessage
  const code = recordString(result, 'code')
  if (code === 'cancelled') return 'Fill cancelled.'
  if (code === 'no-match') return 'No one-time code is available for this site.'
  if (code === 'protocol-mismatch') return 'Update Sesame to fill this code.'
  if (code === 'vault-locked' || code === 'locked') return 'Unlock Sesame, then try again.'
  if (code === 'desktop-unavailable' || code === 'host-not-found') return 'Open Sesame, then try again.'
  if (/approval-declined/.test(code)) return 'Fill declined.'
  if (/approval-unavailable|approval-timeout|stale-request/.test(code)) return 'Approval expired. Try again.'
  if (/host-disconnected|host-exited|host-communication-failed|timeout/.test(code)) {
    return 'Desktop disconnected. Reopen Sesame.'
  }
  if (/page-changed|stale-document/.test(code)) return 'The page changed. Try filling again.'
  if (code === 'field-write-failed') return 'Site blocked the fill. Nothing was submitted.'
  if (/no-fields|multiple-matches/.test(code)) return 'Sesame cannot fill this form.'
  return 'Sesame could not fill this form.'
}

export function identityFillMessage(result: unknown): string {
  if (isRecord(result) && result.ok === true) {
    return 'Identity filled.'
  }
  const code = recordString(result, 'code')
  if (code === 'no-fields') return 'No identity fields to fill on this form.'
  if (code === 'stale-document') return 'Page changed. Try again.'
  if (code === 'field-write-failed') return 'Site blocked the fill. Nothing was submitted.'
  if (code === 'vault-locked' || code === 'locked') return 'Unlock Sesame, then try again.'
  if (code === 'no-match') return 'Add an identity in Sesame.'
  if (code === 'approval-declined' || code === 'cancelled') return 'Fill declined.'
  if (code === 'approval-timeout') return 'Approval expired. Try again.'
  if (code === 'multiple-matches') return 'Click in the form you want to fill.'
  if (code === 'protocol-mismatch') return 'Update Sesame to fill this identity.'
  if (code === 'origin-mismatch') return 'The page changed. Try filling again.'
  return fillMessage(result)
}

const UNCONFIRMED_WRITE_MESSAGE = 'Sesame did not confirm the change. Check your vault before trying again.'

export function createMessage(result: unknown): string {
  const lookalike = lookalikeWarningForResult(result)
  if (lookalike) return lookalike
  if (isRecord(result) && result.ok === true) {
    return result.usernameFilled === true
      ? 'Sesame filled your email and password and saved the new login. Submit the form, then confirm in Sesame.'
      : 'Sesame saved a new login. Submit the form, then confirm in Sesame.'
  }
  const code = recordString(result, 'code')
  if (code === 'write-unconfirmed') return UNCONFIRMED_WRITE_MESSAGE
  if (code === 'password-change-form') return 'Choose Change password in the Sesame popup for this form.'
  if (code === 'not-registration-form') return 'This is not a sign-up form.'
  if (code === 'multiple-matches') return 'Multiple forms found.'
  if (code === 'pending-version-unsupported') return 'Update the Sesame desktop app to create passwords here.'
  if (code === 'protocol-mismatch') return 'Update Sesame and the extension, then try again.'
  if (code === 'password-limit-too-short') return "This site's password limit is too short."
  if (code === 'vault-locked' || code === 'locked') return 'Unlock Sesame, then try again.'
  if (code === 'approval-declined' || code === 'cancelled') return 'Nothing was created.'
  if (code === 'approval-timeout' || code === 'approval-unavailable' || code === 'stale-request') return 'The approval expired. Try again.'
  if (code === 'desktop-unavailable' || code === 'host-not-found') return 'Open Sesame, then try again.'
  if (code === 'host-disconnected' || code === 'host-exited' || code === 'host-communication-failed' || code === 'timeout') {
    return 'Desktop disconnected. Reopen Sesame.'
  }
  if (code === 'page-changed' || code === 'stale-document') return 'Page changed. Check your vault.'
  if (code === 'fill-in-progress') return 'Sesame is busy. Try again shortly.'
  return 'Sesame could not create a password for this form.'
}

export function changeMessage(result: unknown): string {
  const lookalike = lookalikeWarningForResult(result)
  if (lookalike) return lookalike
  const code = recordString(result, 'code')
  if (code === 'write-unconfirmed') return UNCONFIRMED_WRITE_MESSAGE
  if (code === 'not-password-change-form') return 'This is not a password change form.'
  if (code === 'no-match') return 'No saved login matches this site.'
  if (code === 'multiple-matches') return 'Multiple forms found.'
  if (code === 'pending-version-unsupported') return 'Update the Sesame desktop app to change passwords here.'
  if (code === 'protocol-mismatch') return 'Update Sesame and the extension, then try again.'
  if (code === 'password-limit-too-short') return "This site's password limit is too short."
  if (code === 'vault-locked' || code === 'locked') return 'Unlock Sesame, then try again.'
  if (code === 'approval-declined') return 'Change declined. Nothing changed.'
  if (code === 'cancelled') return 'Cancelled. Check your vault for the new password.'
  if (code === 'approval-timeout' || code === 'approval-unavailable' || code === 'stale-request') return 'The approval expired. Try again.'
  if (code === 'desktop-unavailable' || code === 'host-not-found') return 'Open Sesame, then try again.'
  if (code === 'host-disconnected' || code === 'host-exited' || code === 'host-communication-failed' || code === 'timeout') {
    return 'Desktop disconnected. Reopen Sesame.'
  }
  if (code === 'page-changed' || code === 'stale-document') return 'Page changed. Check your vault.'
  if (code === 'fill-in-progress') return 'Sesame is busy. Try again shortly.'
  return 'Sesame could not change the password for this form.'
}

function recordString(value: unknown, key: string): string {
  return typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)[key] === 'string'
    ? (value as Record<string, string>)[key]
    : ''
}

function sameFields(left: IdentityFieldKey[], right: IdentityFieldKey[]): boolean {
  return left.length === right.length && left.every((field, index) => field === right[index])
}
