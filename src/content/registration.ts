import { isUsernameField, labelText } from './field-detector'
import type { FillPhase } from './field-writer'
import { isVisibleInput } from '../shared/dom'
import { isRecord } from '../shared/values'
import { collectInputs, collectInputsOfType } from './input-scan'

const REGISTRATION_VERSION = 1

export type RegistrationOutcome =
  | { version: 1; ok: true; code: 'registration-filled'; fieldsFilled: number; usernameFilled?: boolean; maxLength?: number }
  | { version: 1; ok: false; code: string }

export type PasswordSurfaceKind = 'none' | 'login' | 'registration' | 'password-change' | 'ambiguous'

export function inspectRegistrationSurface(): boolean {
  return inspectPasswordSurface() === 'registration'
}

export function inspectPasswordSurface(): PasswordSurfaceKind {
  return classifyPasswordFields(visiblePasswordFields())
}

export function classifyPasswordFields(fields: HTMLInputElement[]): PasswordSurfaceKind {
  if (fields.length === 0) return 'none'
  if (fields.length > 3) return 'ambiguous'
  const hasCurrent = fields.some(isCurrentPasswordField)
  const hasRegistration = fields.some(isRegistrationField)
  if (hasCurrent && hasRegistration) return 'password-change'
  if (hasCurrent && fields.length > 1) return 'ambiguous'
  if (hasRegistration || fields.length > 1) {
    const owners = new Set(fields.map((field) => field.form ?? field.parentElement ?? field))
    return owners.size === 1 ? 'registration' : 'ambiguous'
  }
  return 'login'
}

const OTHER_RECIPIENT_HINT = /invite|refer|friend|recipient|coupon|promo|voucher|gift|backup|recovery|emergency|secondary|parent|guardian|billing|shipping/
const CONFIRM_EMAIL_HINT = /confirm|repeat|retype|re-?enter|verify|again/

function fieldHints(field: HTMLInputElement): string {
  return [
    field.name,
    field.id,
    field.placeholder,
    field.getAttribute('aria-label') ?? '',
    labelText(field),
  ].join(' ').toLowerCase()
}

function isEmailInput(field: HTMLInputElement): boolean {
  return field.type.toLowerCase() === 'email'
    || tokens(field.autocomplete).includes('email')
    || /e-?mail/.test(fieldHints(field))
}

function registrationOwnerFor(passwordFields: readonly HTMLInputElement[], allInputs: readonly HTMLInputElement[]): Element | null {
  const first = passwordFields[0]
  if (!first) return null
  if (first.form) return first.form
  const passwordSet = new Set<HTMLInputElement>(passwordFields)
  let container = first.parentElement
  while (container && container !== document.body && container !== document.documentElement) {
    const inside = allInputs.filter((field) => container!.contains(field))
    const containsAllPasswords = passwordFields.every((field) => container!.contains(field))
    const hasExtraPassword = inside.some((field) => field.type.toLowerCase() === 'password' && !passwordSet.has(field))
    if (hasExtraPassword) break
    if (containsAllPasswords && inside.some((field) => field.type.toLowerCase() !== 'password' && isUsernameField(field))) {
      return container
    }
    container = container.parentElement
  }
  return first.parentElement ?? first
}

function registrationUsernameTargets(passwordFields: readonly HTMLInputElement[], username: string): HTMLInputElement[] {
  const scan = collectInputs(document)
  if (scan.truncated) return []
  const owner = registrationOwnerFor(passwordFields, scan.inputs)
  if (!owner) return []
  const form = passwordFields[0]?.form ?? null
  const candidates = scan.inputs.filter((field) => {
    if (field.type.toLowerCase() === 'password' || field.disabled || field.readOnly) return false
    if (!isVisibleInput(field, { rejectAriaHiddenAncestor: true, minimumSize: 1 })) return false
    if (!isUsernameField(field)) return false
    if (OTHER_RECIPIENT_HINT.test(fieldHints(field))) return false
    return form ? field.form === form : field.form === null && owner.contains(field)
  })
  if (candidates.length === 0) return []

  const emailLike = candidates.filter(isEmailInput)
  if (username.includes('@')) {
    if (emailLike.length > 0) {
      const primary = emailLike.find((field) => !CONFIRM_EMAIL_HINT.test(fieldHints(field))) ?? emailLike[0]
      const confirm = emailLike.find((field) => field !== primary && CONFIRM_EMAIL_HINT.test(fieldHints(field)))
      return confirm ? [primary, confirm] : [primary]
    }
    return candidates.length === 1 ? [candidates[0]] : []
  }

  const nonEmail = candidates.filter((field) => !isEmailInput(field))
  if (nonEmail.length > 0) return [nonEmail[0]]
  return candidates.length === 1 ? [candidates[0]] : []
}

function writeInputValue(
  field: HTMLInputElement,
  value: string,
  nativeValueSetter: (this: HTMLInputElement, value: string) => void,
): boolean {
  try {
    try {
      field.focus({ preventScroll: true })
    } catch {
      field.focus()
    }
    nativeValueSetter.call(field, value)
    const inputEvent = typeof InputEvent === 'function'
      ? new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' })
      : new Event('input', { bubbles: true, composed: true })
    field.dispatchEvent(inputEvent)
    field.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
    return true
  } catch {
    return false
  }
}

const MAX_USERNAME_BYTES = 4096
const UNSAFE_USERNAME_CHAR = /[\p{Cc}\p{Cf}\p{Cs}]/u

function cleanOptionalUsername(username: string | null | undefined): string {
  if (typeof username !== 'string') return ''
  const trimmed = username.trim()
  if (trimmed.length === 0 || UNSAFE_USERNAME_CHAR.test(trimmed)) return ''
  if (new TextEncoder().encode(trimmed).byteLength > MAX_USERNAME_BYTES) return ''
  return trimmed
}

export function fillRegistrationSurface(
  expectedOrigin: string,
  password: string,
  username?: string | null,
): RegistrationOutcome {
  if (typeof expectedOrigin !== 'string' || location.origin !== expectedOrigin) {
    return failure('origin-mismatch')
  }
  if (typeof password !== 'string' || password.length < 16 || password.length > 128) {
    return failure('registration-fill-failed')
  }

  const passwordFields = visiblePasswordFields()
  if (passwordFields.length === 0) return failure('no-fields')
  if (passwordFields.length > 3) return failure('multiple-matches')
  if (passwordFields.some(isCurrentPasswordField)) return failure('password-change-form')
  if (!(passwordFields.length > 1 || passwordFields.some(isRegistrationField))) {
    return failure('not-registration-form')
  }

  const owners = new Set(passwordFields.map((field) => field.form ?? field.parentElement ?? field))
  if (owners.size > 1) return failure('multiple-matches')
  if (!fitsPasswordLimit(password, passwordFields)) return failure('password-limit-too-short')

  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (typeof nativeValueSetter !== 'function') return failure('field-write-failed')

  let usernameFilled = false
  const cleanedUsername = cleanOptionalUsername(username)
  if (cleanedUsername) {
    const usernameTargets = registrationUsernameTargets(passwordFields, cleanedUsername)
    for (const target of usernameTargets) {
      if (target.maxLength >= 0 && cleanedUsername.length > target.maxLength) continue
      if (writeInputValue(target, cleanedUsername, nativeValueSetter)) {
        usernameFilled = true
      }
    }
  }

  let fieldsFilled = 0
  for (const field of passwordFields) {
    if (!writeInputValue(field, password, nativeValueSetter)) {
      return failure('field-write-failed')
    }
    fieldsFilled += 1
  }
  return usernameFilled
    ? { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled, usernameFilled: true }
    : { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled }
}

type PendingRegistration = { token: string; origin: string }
type RegistrationWorld = typeof globalThis & {
  __sesamePendingRegistrationV1?: PendingRegistration
  __sesameSignupSubmitCleanupV1?: () => void
}
const PENDING_REGISTRATION_KEY = '__sesamePendingRegistrationV1'
const SIGNUP_SUBMIT_CLEANUP_KEY = '__sesameSignupSubmitCleanupV1'

function clearPendingRegistration(world: RegistrationWorld): void {
  try {
    delete world[PENDING_REGISTRATION_KEY]
  } catch {
    world[PENDING_REGISTRATION_KEY] = undefined
  }
}

export function fillGeneratedRegistration(
  expectedOrigin: string,
  documentToken: string,
  password: string | null,
  phase: FillPhase = 'fill',
  username?: string | null,
): RegistrationOutcome {
  if (typeof expectedOrigin !== 'string' || location.origin !== expectedOrigin) return failure('origin-mismatch')
  if (typeof documentToken !== 'string' || documentToken.length < 16 || documentToken.length > 128) {
    return failure('stale-document')
  }
  const world = globalThis as RegistrationWorld
  if (phase === 'clear') {
    const pending = world[PENDING_REGISTRATION_KEY]
    if (pending?.token === documentToken && pending.origin === expectedOrigin) clearPendingRegistration(world)
    return failure('registration-fill-failed')
  }
  if (phase === 'prepare') {
    if (inspectPasswordSurface() !== 'registration') return failure('not-registration-form')
    Object.defineProperty(world, PENDING_REGISTRATION_KEY, {
      configurable: true,
      value: { token: documentToken, origin: expectedOrigin },
      writable: true,
    })
    const maxLength = passwordLengthLimit(visiblePasswordFields())
    return maxLength === undefined
      ? { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled: 1 }
      : { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled: 1, maxLength }
  }
  const pending = world[PENDING_REGISTRATION_KEY]
  clearPendingRegistration(world)
  if (!pending || pending.token !== documentToken || pending.origin !== expectedOrigin) return failure('stale-document')
  return fillRegistrationSurface(expectedOrigin, password ?? '', username)
}

export function armSignupUsernameCapture(
  expectedOrigin: string,
  send?: (username: string) => void,
): boolean {
  if (typeof expectedOrigin !== 'string' || location.origin !== expectedOrigin) return false
  const world = globalThis as RegistrationWorld
  world[SIGNUP_SUBMIT_CLEANUP_KEY]?.()
  const targetForm = visiblePasswordFields()[0]?.form ?? null
  let done = false

  const cleanup = () => {
    document.removeEventListener('submit', emit, true)
    if (world[SIGNUP_SUBMIT_CLEANUP_KEY] === cleanup) {
      world[SIGNUP_SUBMIT_CLEANUP_KEY] = undefined
    }
  }

  const emit = (event: Event) => {
    if (done) return
    if (targetForm) {
      if (event.target !== targetForm) return
    } else if (!(event.target instanceof HTMLFormElement)
      || !visiblePasswordFields().some((field) => (event.target as HTMLFormElement).contains(field))) {
      return
    }
    done = true
    cleanup()
    if (location.origin !== expectedOrigin) return
    const username = cleanOptionalUsername(captureSignupUsername())
    if (!username) return
    if (send) {
      send(username)
      return
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      void chrome.runtime.sendMessage({ type: 'sesame:signup-submitted', username }).catch(() => undefined)
    }
  }

  world[SIGNUP_SUBMIT_CLEANUP_KEY] = cleanup
  document.addEventListener('submit', emit, true)
  return true
}

export function captureSignupUsername(): string {
  if (inspectPasswordSurface() !== 'registration') return ''
  const passwordFields = visiblePasswordFields()
  if (passwordFields.length === 0) return ''
  const scan = collectInputs(document)
  if (scan.truncated) return ''
  const owner = registrationOwnerFor(passwordFields, scan.inputs)
  if (!owner) return ''
  const form = passwordFields[0].form
  const candidates = scan.inputs.filter((field) => {
    if (field.type.toLowerCase() === 'password' || field.disabled || field.readOnly) return false
    if (!isVisibleInput(field, { rejectAriaHiddenAncestor: true, minimumSize: 1 })) return false
    if (!isUsernameField(field)) return false
    if (OTHER_RECIPIENT_HINT.test(fieldHints(field))) return false
    if (CONFIRM_EMAIL_HINT.test(fieldHints(field))) return false
    return form ? field.form === form : field.form === null && owner.contains(field)
  })
  const primary = candidates.find((field) => field.value.trim().length > 0) ?? candidates[0]
  return primary?.value ?? ''
}

export interface SignupCapture {
  origin: string
  username: string
  password: string
}

export function captureSignupSubmission(): SignupCapture | null {
  if (inspectPasswordSurface() !== 'registration') return null
  const passwordFields = visiblePasswordFields()
  if (passwordFields.length === 0) return null
  const password = passwordFields[0].value
  if (password.length === 0) return null

  const owner = passwordFields[0].form ?? passwordFields[0].parentElement ?? passwordFields[0]
  const scan = collectInputs(document)
  if (scan.truncated) return null
  const usernameField = scan.inputs
    .filter((field) => field.type !== 'password' && isVisibleInput(field, { rejectAriaHiddenAncestor: true, minimumSize: 1 }) && isUsernameField(field))
    .find((field) => (field.form ?? field.parentElement ?? field) === owner)

  return { origin: location.origin, username: usernameField?.value ?? '', password }
}

export interface UpdateCapture {
  origin: string
  username: string
  password: string
}

export function captureUpdateSubmission(): UpdateCapture | null {
  if (inspectPasswordSurface() !== 'password-change') return null
  const passwordFields = visiblePasswordFields()
  const newPasswordField = passwordFields.find(isRegistrationField)
  if (!newPasswordField) return null
  const password = newPasswordField.value
  if (password.length === 0) return null

  const owner = newPasswordField.form ?? newPasswordField.parentElement ?? newPasswordField
  const scan = collectInputs(document)
  if (scan.truncated) return null
  const usernameField = scan.inputs
    .filter((field) => field.type !== 'password' && isVisibleInput(field, { rejectAriaHiddenAncestor: true, minimumSize: 1 }) && isUsernameField(field))
    .find((field) => (field.form ?? field.parentElement ?? field) === owner)

  return { origin: location.origin, username: usernameField?.value ?? '', password }
}

export function normalizeRegistrationOutcome(value: unknown): RegistrationOutcome {
  if (!isRecord(value) || value.version !== REGISTRATION_VERSION) {
    return failure('registration-fill-failed')
  }
  if (value.ok === true
    && value.code === 'registration-filled'
    && Number.isInteger(value.fieldsFilled)
    && (value.fieldsFilled as number) >= 1
    && (value.fieldsFilled as number) <= 3
    && (value.usernameFilled === undefined || typeof value.usernameFilled === 'boolean')
    && (value.maxLength === undefined || isPasswordLengthLimit(value.maxLength))) {
    const outcome: RegistrationOutcome = {
      version: REGISTRATION_VERSION,
      ok: true,
      code: 'registration-filled',
      fieldsFilled: value.fieldsFilled as number,
    }
    if (value.usernameFilled === true) outcome.usernameFilled = true
    if (value.maxLength !== undefined) outcome.maxLength = value.maxLength as number
    return outcome
  }
  const safeCodes = new Set([
    'field-write-failed', 'multiple-matches', 'no-fields', 'not-registration-form',
    'origin-mismatch', 'password-change-form', 'password-limit-too-short', 'registration-fill-failed', 'stale-document',
  ])
  return failure(typeof value.code === 'string' && safeCodes.has(value.code)
    ? value.code
    : 'registration-fill-failed')
}

export function visiblePasswordFields(): HTMLInputElement[] {
  const scan = collectInputsOfType(document, 'password')
  if (scan.truncated) return []
  return scan.inputs.filter((field) => {
    if (field.disabled || field.readOnly) return false
    const style = getComputedStyle(field)
    const bounds = field.getBoundingClientRect()
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && Number(style.opacity) !== 0
      && bounds.width > 0
      && bounds.height > 0
  })
}

export function isCurrentPasswordField(field: HTMLInputElement): boolean {
  const hints = `${field.name} ${field.id} ${field.autocomplete}`.toLowerCase()
  return tokens(field.autocomplete).includes('current-password') || /(?:current|old)[-_ ]?pass/.test(hints)
}

export function isRegistrationField(field: HTMLInputElement): boolean {
  const hints = `${field.name} ${field.id} ${field.autocomplete} ${field.form?.name ?? ''} ${field.form?.id ?? ''}`.toLowerCase()
  return tokens(field.autocomplete).includes('new-password')
    || /new[-_ ]?pass|confirm|register|sign[-_ ]?up|create[-_ ]?(?:account|pass)/.test(hints)
}

export function passwordLengthLimit(fields: readonly HTMLInputElement[]): number | undefined {
  const limits = fields.map((field) => field.maxLength).filter(isPasswordLengthLimit)
  return limits.length > 0 ? Math.min(...limits) : undefined
}

export function fitsPasswordLimit(password: string, fields: readonly HTMLInputElement[]): boolean {
  const limit = passwordLengthLimit(fields)
  return limit === undefined || password.length <= limit
}

export function isPasswordLengthLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 524_288
}

function tokens(value: unknown): string[] {
  return String(value ?? '').toLowerCase().split(/\s+/).filter(Boolean)
}

function failure(code: string): RegistrationOutcome {
  return { version: REGISTRATION_VERSION, ok: false, code }
}
