import { isRecord } from '../shared/values'
import { writeForm, type FieldWrite, type FillPhase } from './field-writer'
import { matchesPreparedForm, prepareForm, readPageForms, selectedForm, type PageForm, type PreparedForm } from './page-forms'

const REGISTRATION_VERSION = 1

export type RegistrationOutcome =
  | { version: 1; ok: true; code: 'registration-filled'; fieldsFilled: number; usernameFilled?: boolean; maxLength?: number }
  | { version: 1; ok: false; code: string }

export type PasswordSurfaceKind = 'none' | 'login' | 'registration' | 'password-change' | 'ambiguous'

export function inspectRegistrationSurface(): boolean {
  return inspectPasswordSurface() === 'registration'
}

export function inspectPasswordSurface(): PasswordSurfaceKind {
  const form = selectedForm()
  if (form === 'multiple-matches') return 'ambiguous'
  return !form || form.kind === 'username' ? 'none' : form.kind
}

function registrationUsernameTargets(form: PageForm, username: string): HTMLInputElement[] {
  if (username.includes('@') && form.email) {
    return form.repeatEmail ? [form.email, form.repeatEmail] : [form.email]
  }
  return form.username ? [form.username] : []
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

  return writeRegistration(expectedOrigin, selectedForm(), password, username)
}

function writeRegistration(
  origin: string,
  form: ReturnType<typeof selectedForm>,
  password: string,
  username?: string | null,
): RegistrationOutcome {
  if (form === 'multiple-matches' || form?.kind === 'ambiguous') return failure('multiple-matches')
  if (!form || form.kind === 'none' || form.kind === 'username') return failure('no-fields')
  if (form.kind === 'password-change') return failure('password-change-form')
  if (form.kind !== 'registration') return failure('not-registration-form')
  if (form.covered) return failure('field-covered')
  if (!fitsPasswordLimit(password, form.newPasswords)) return failure('password-limit-too-short')
  const writes: FieldWrite[] = []
  const cleaned = cleanOptionalUsername(username)
  if (cleaned) {
    for (const field of registrationUsernameTargets(form, cleaned)) {
      if (field.maxLength >= 0 && cleaned.length > field.maxLength) continue
      writes.push({ field, value: cleaned })
    }
  }
  const usernameFilled = writes.length > 0
  for (const field of form.newPasswords) writes.push({ field, value: password })
  if (!writeForm(origin, form, writes)) return failure('field-write-failed')
  const fieldsFilled = form.newPasswords.length
  return usernameFilled
    ? { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled, usernameFilled: true }
    : { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled }
}

type PendingRegistration = { token: string; origin: string; form: PreparedForm }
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
    const form = selectedForm()
    if (form === 'multiple-matches') return failure('multiple-matches')
    if (form?.kind !== 'registration') return failure('not-registration-form')
    if (form.covered) return failure('field-covered')
    Object.defineProperty(world, PENDING_REGISTRATION_KEY, {
      configurable: true,
      value: { token: documentToken, origin: expectedOrigin, form: prepareForm(form) },
      writable: true,
    })
    const maxLength = passwordLengthLimit(form.newPasswords)
    return maxLength === undefined
      ? { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled: 1 }
      : { version: REGISTRATION_VERSION, ok: true, code: 'registration-filled', fieldsFilled: 1, maxLength }
  }
  if (phase !== 'fill') return failure('stale-document')
  const pending = world[PENDING_REGISTRATION_KEY]
  clearPendingRegistration(world)
  if (!pending || pending.token !== documentToken || pending.origin !== expectedOrigin) return failure('stale-document')
  const form = selectedForm()
  if (!matchesPreparedForm(pending.form, form)) return failure('stale-document')
  if (typeof password !== 'string' || password.length < 16 || password.length > 128) return failure('registration-fill-failed')
  return writeRegistration(expectedOrigin, form, password, username)
}

export function armSignupUsernameCapture(
  expectedOrigin: string,
  send?: (username: string) => void,
): boolean {
  if (typeof expectedOrigin !== 'string' || location.origin !== expectedOrigin) return false
  const world = globalThis as RegistrationWorld
  world[SIGNUP_SUBMIT_CLEANUP_KEY]?.()
  const target = selectedForm()
  if (target === 'multiple-matches' || target?.kind !== 'registration' || !(target.owner instanceof HTMLFormElement)) return false
  const targetForm = target.owner

  const cleanup = () => {
    EventTarget.prototype.removeEventListener.call(targetForm, 'submit', emit, true)
    window.removeEventListener('pagehide', cleanup)
    if (world[SIGNUP_SUBMIT_CLEANUP_KEY] === cleanup) {
      world[SIGNUP_SUBMIT_CLEANUP_KEY] = undefined
    }
  }

  const emit = (event: Event) => {
    if (event.target !== targetForm || location.origin !== expectedOrigin) return
    const form = readPageForms().forms.find((candidate) => candidate.owner === targetForm)
    if (form?.kind !== 'registration') return
    const username = cleanOptionalUsername(capturedUsername(form))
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
  EventTarget.prototype.addEventListener.call(targetForm, 'submit', emit, true)
  window.addEventListener('pagehide', cleanup)
  return true
}

function capturedUsername(form: PageForm): string {
  return form.username?.value.trim() || form.email?.value || ''
}

export function captureSignupUsername(): string {
  const form = selectedForm()
  return form !== 'multiple-matches' && form?.kind === 'registration' ? capturedUsername(form) : ''
}

export interface SignupCapture {
  origin: string
  username: string
  password: string
}

function captureSubmission(form: PageForm): SignupCapture | null {
  const password = form.newPasswords[0]?.value
  return password ? { origin: location.origin, username: capturedUsername(form), password } : null
}

export function captureSignupSubmission(form: ReturnType<typeof selectedForm> = selectedForm()): SignupCapture | null {
  return form !== 'multiple-matches' && form?.kind === 'registration' ? captureSubmission(form) : null
}

export type UpdateCapture = SignupCapture

export function captureUpdateSubmission(form: ReturnType<typeof selectedForm> = selectedForm()): UpdateCapture | null {
  return form !== 'multiple-matches' && form?.kind === 'password-change' ? captureSubmission(form) : null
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
    'field-covered', 'field-write-failed', 'multiple-matches', 'no-fields', 'not-registration-form',
    'origin-mismatch', 'password-change-form', 'password-limit-too-short', 'registration-fill-failed', 'stale-document',
  ])
  return failure(typeof value.code === 'string' && safeCodes.has(value.code)
    ? value.code
    : 'registration-fill-failed')
}

export function visiblePasswordFields(): HTMLInputElement[] {
  return readPageForms().inputs.filter((input) => input.type === 'password')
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

function failure(code: string): RegistrationOutcome {
  return { version: REGISTRATION_VERSION, ok: false, code }
}
