// Closed shadow root; never reads field values or submits.
import { documentMethod, documentProperty } from '../shared/dom'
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
import { cardFieldsForInput } from './card-fields'
import { oneTimeCodeKindForField } from './one-time-code'
import { isRecord } from '../shared/values'
import {
  cardFillMessage, changeMessage, createMessage, fillMessage, identityFillMessage, oneTimeCodeMessage, recordString,
} from '../shared/fill-messages'
export { cardFillMessage, changeMessage, createMessage, fillMessage, identityFillMessage, oneTimeCodeMessage }
import { eventTargetInput, focusedControl } from './input-scan'
import { formOfField, holdPromptField, readPageForms } from './page-forms'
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
  const properties = Array.from(getComputedStyle(documentProperty('documentElement')))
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

function overlayPlan(field: HTMLInputElement, page: ReturnType<typeof readPageForms>): OverlayPlan | null {
  const { forms, inputs } = page
  if (!inputs.includes(field)) return null
  const form = formOfField(forms, field)
  const credential = form && (field === form.username || field === form.email || field === form.repeatEmail
    || field === form.current || form.newPasswords.includes(field))
  if (credential && (form.kind === 'login' || form.kind === 'username')) {
    return { kind: form.kind, cardFields: [], identityFields: [] }
  }
  if (credential && form.kind === 'registration') {
    const identityFields = identityFieldKeysForTargets(identityTargetsInSurface(field, page).targets)
    return { kind: form.kind, cardFields: [], identityFields }
  }
  const cardFields = cardAnchorFields(field, Boolean(credential))
  if (cardFields.length) return { kind: 'card', cardFields, identityFields: [] }
  if (oneTimeCodeKindForField(field, page.scan.inputs)) return { kind: 'code', cardFields, identityFields: [] }
  if (form?.kind !== 'none' || !identityFieldForInput(field)) return null
  const identityFields = identityFieldKeysForTargets(identityTargetsInSurface(field, page).targets)
  if (identityFields.length > 1 || (identityFields.length === 1 && declaresIdentityField(field))) {
    return { kind: 'identity', cardFields, identityFields }
  }
  return null
}

let sharedHostId: string | undefined

type OverlayGlobal = typeof globalThis & {
  sesameOverlayPresentStatus?: (text: string, complete?: boolean) => boolean
}

export function overlayHost(): HTMLDivElement | null {
  return sharedHostId ? (documentMethod('getElementById')(sharedHostId) as HTMLDivElement | null) : null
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
    documentMethod('getElementById')(hostId)?.remove()
    const createElement = documentMethod('createElement')
    host = createElement('div')
    host.id = hostId
    const shadow = host.attachShadow({ mode: 'closed' })
    // Built from DOM nodes, never parsed from a string.
    const style = createElement('style')
    style.textContent = `${resetsAgainstThePage()}${OVERLAY_CSS}`
    place = createElement('style')
    shadow.append(style, place)

    const surface = createElement('div')
    surface.className = 'card'
    card = surface

    const mark = createElement('span')
    mark.className = 'mark'
    mark.setAttribute('aria-hidden', 'true')
    const svgNamespace = 'http://www.w3.org/2000/svg'
    const icon = documentMethod('createElementNS')(svgNamespace, 'svg')
    icon.setAttribute('viewBox', '0 0 512 512')
    const keyhole = documentMethod('createElementNS')(svgNamespace, 'path')
    keyhole.setAttribute('d', 'M256 119C302 119 339 156 339 202C339 233 322 260 296 274L327 367C330 378 323 387 312 387H200C189 387 182 378 185 367L216 274C190 260 173 233 173 202C173 156 210 119 256 119Z')
    keyhole.setAttribute('fill', 'currentColor')
    icon.append(keyhole)
    mark.append(icon)

    const fill = createElement('button')
    fill.className = 'fill'
    fill.type = 'button'
    fill.textContent = 'Fill with Sesame'

    const identityFill = createElement('button')
    identityFill.className = 'identity'
    identityFill.type = 'button'
    identityFill.hidden = true
    identityFill.textContent = 'Fill identity'

    const cardFill = createElement('button')
    cardFill.className = 'fill'
    cardFill.type = 'button'
    cardFill.hidden = true
    cardFill.textContent = 'Fill card'

    const codeFill = createElement('button')
    codeFill.className = 'code'
    codeFill.type = 'button'
    codeFill.hidden = true
    codeFill.textContent = 'Fill code'

    const generate = createElement('select')
    generate.className = 'choice'
    generate.hidden = true
    generate.setAttribute('aria-label', 'Password format')
    for (const [value, label] of REGISTRATION_CHOICES) {
      const option = createElement('option')
      option.value = value
      option.textContent = label
      generate.append(option)
    }
    generate.value = choiceValue

    const statusNode = createElement('span')
    statusNode.className = 'status'
    statusNode.setAttribute('role', 'status')

    const close = createElement('button')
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
      if (!promptAttached(host, card)) documentProperty('documentElement').append(host)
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
    const releaseField = holdPromptField(anchorField)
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
      if (started === presentation) presentStatus(registrationMode ? createMessage(null) : fillMessage({ code: 'fill-interrupted' }), false)
    } finally {
      releaseField()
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
      if (started === presentation) presentStatus(message({ code: 'fill-interrupted' }), false)
    } finally {
      clearIdentityFillAnchor()
      filling = false
      renderState()
      positionOverlay()
    }
  }

  function refreshFocusedField() {
    if (stopped) return
    const active = focusedInput()
    if (!active && !anchorField) return
    const page = readPageForms(anchorField && active && anchorField !== active ? null : anchorField ?? active)
    observePageRoots(page.scan.shadowRoots)
    if (anchorField) {
      const safeAnchor = findSafeAnchor(anchorField, page)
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
    if (active) {
      const safeAnchor = findSafeAnchor(active, page)
      if (safeAnchor) showOverlay(safeAnchor)
    }
  }

  function onFocusIn(event: FocusEvent) {
    const target = eventTargetInput(event)
    if (!target) return
    if (filling && isFillFocus(target)) return
    if (target !== dismissedField) dismissedField = null
    showForField(target)
  }

  function onInput(event: Event) {
    if (!event.isTrusted) return
    const target = eventTargetInput(event)
    if (!target || (!confirmation && !isLoginTarget(target)) || target !== focusedInput()) return
    showForField(target)
  }

  function showForField(target: HTMLInputElement) {
    const page = readPageForms(target)
    observePageRoots(page.scan.shadowRoots)
    const safeAnchor = findSafeAnchor(target, page)
    if (safeAnchor) showOverlay(safeAnchor)
    else hideOverlay()
  }

  function onFocusOut() {
    setTimeout(() => {
      if (!host || filling || documentProperty('activeElement') === host) return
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
        (record) => record.type === 'childList' || record.target instanceof HTMLInputElement
          || record.target instanceof HTMLFormElement || record.target instanceof HTMLButtonElement
          || (record.target instanceof Element && anchorField && record.target.contains(anchorField)),
      )
    ) {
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
        'aria-label',
        'aria-hidden',
        'placeholder',
        'form',
        'action',
        'for',
        'name',
        'id',
      ],
    })
  }

  function observePageRoots(roots: ShadowRoot[]) {
    for (const root of roots) {
      if (observedRoots.has(root)) continue
      if (observedShadowRoots >= MAX_OBSERVED_SHADOW_ROOTS) return
      observedShadowRoots += 1
      observeRoot(root)
    }
  }

  observeRoot(documentProperty('documentElement'))
  const addDocumentListener = documentMethod('addEventListener')
  addDocumentListener('focusin', onFocusIn, true)
  addDocumentListener('input', onInput, true)
  addDocumentListener('focusout', onFocusOut, true)
  addDocumentListener('keydown', onKeyDown, true)
  addDocumentListener('fullscreenchange', refreshFocusedField, true)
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
    const removeDocumentListener = documentMethod('removeEventListener')
    removeDocumentListener('focusin', onFocusIn, true)
    removeDocumentListener('input', onInput, true)
    removeDocumentListener('focusout', onFocusOut, true)
    removeDocumentListener('keydown', onKeyDown, true)
    removeDocumentListener('fullscreenchange', refreshFocusedField, true)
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
  const active = focusedControl()
  return active instanceof HTMLInputElement ? active : null
}

export function findSafeAnchor(field: HTMLInputElement, page = readPageForms(field)): SafeAnchor | null {
  const plan = overlayPlan(field, page)
  return plan && !insidePageLayer(field) ? { field, plan } : null
}

function loginFilled(result: unknown): boolean {
  const surface = recordString(result, 'surface')
  return (!surface || surface === 'login') && recordString(result, 'state') === 'filled' && !recordString(result, 'code')
}

export function cardAnchorFields(field: HTMLInputElement, isSignInField: boolean): CardFieldKey[] {
  return isSignInField ? [] : cardFieldsForInput(field)
}

function sameFields(left: IdentityFieldKey[], right: IdentityFieldKey[]): boolean {
  return left.length === right.length && left.every((field, index) => field === right[index])
}
