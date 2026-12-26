// Binds prepare/fill to the same document; never submits.
import { isVisibleInput } from '../shared/dom'
import { matchesPreparedForm, prepareForm, selectedForm, type PageForm, type PreparedForm } from './page-forms'

export interface Credential {
  username: string
  password: string
}

export type FillOutcome =
  | { ok: true; usernameFilled: boolean; passwordFilled: boolean }
  | { ok: false; code: string }

export type FillPhase = 'prepare' | 'fill' | 'clear'
type PendingFill = { token: string; origin: string; form: PreparedForm }
type IsolatedWorld = typeof globalThis & {
  __sesamePendingFillV1?: PendingFill
  __sesameFocusingInput?: HTMLInputElement
  __sesameLoginTarget?: WeakSet<HTMLInputElement>
}
const PENDING_KEY = '__sesamePendingFillV1'

export function fillLoginSurface(
  expectedOrigin: string,
  documentToken: string,
  credential: Credential | null,
  phase: FillPhase = 'fill',
): FillOutcome {
  if (typeof expectedOrigin !== 'string' || location.origin !== expectedOrigin) {
    return failure('origin-mismatch')
  }
  if (typeof documentToken !== 'string' || documentToken.length < 16 || documentToken.length > 128) {
    return failure('stale-document')
  }

  const isolated = globalThis as IsolatedWorld
  let prepared: PreparedForm | undefined
  if (phase === 'clear') {
    const pending = isolated[PENDING_KEY]
    if (pending?.token === documentToken && pending.origin === expectedOrigin) {
      clearPending(isolated)
    }
    return success(false, false)
  }
  if (phase !== 'prepare' && phase !== 'fill') return failure('stale-document')
  if (phase === 'fill') {
    const pending = isolated[PENDING_KEY]
    clearPending(isolated)
    if (!pending || pending.token !== documentToken || pending.origin !== expectedOrigin) {
      return failure('stale-document')
    }
    prepared = pending.form
  }

  const form = selectedForm()
  if (prepared && !matchesPreparedForm(prepared, form)) return failure('stale-document')
  if (form === 'multiple-matches') return failure('multiple-matches')
  if (!form || form.kind === 'none') return failure('no-fields')
  if (form.kind !== 'login' && form.kind !== 'username') return failure('signup-or-password-change')
  if (form.covered) return failure('field-covered')
  const { username, current } = form
  if (phase === 'prepare') {
    Object.defineProperty(isolated, PENDING_KEY, {
      configurable: true,
      value: { token: documentToken, origin: expectedOrigin, form: prepareForm(form) },
      writable: true,
    })
    return success(Boolean(username), Boolean(current))
  }
  if (!credential || typeof credential.username !== 'string'
    || (current ? typeof credential.password !== 'string' || !credential.password : !credential.username)) {
    return failure('fill-failed')
  }
  try {
    const writes: FieldWrite[] = []
    if (username && credential.username) writes.push({ field: username, value: credential.username, login: !current })
    if (current) writes.push({ field: current, value: credential.password, login: true })
    return writeForm(expectedOrigin, form, writes)
      ? success(Boolean(username && credential.username), Boolean(current))
      : failure('field-write-failed')
  } finally {
    credential.username = ''
    credential.password = ''
    clearPending(isolated)
  }
}

export interface FieldWrite {
  field: HTMLInputElement
  value: string
  login?: boolean
}

export function writeForm(origin: string, form: PageForm, writes: FieldWrite[]): boolean {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (!setter) return false
  const prepared = prepareForm(form)
  const observer = new MutationObserver(() => {})
  const roots = new Set<Node>([document, ...writes.map(({ field }) => field.getRootNode())])
  try {
    for (const root of roots) observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
    for (const { field, value, login } of writes) {
      const password = form.current === field || form.newPasswords.includes(field)
      const valid = () => {
        if (location.origin !== origin || !isVisibleInput(field) || (field.type === 'password') !== password) return false
        if (observer.takeRecords().length === 0) return true
        const fresh = selectedForm()
        return fresh !== 'multiple-matches' && fresh?.owner === form.owner && matchesPreparedForm(prepared, fresh)
      }
      if (!setValue(field, value, setter, login ? 'login' : undefined, valid)) return false
    }
    return true
  } finally {
    observer.disconnect()
  }
}

export function clearLoginTarget() {
  delete (globalThis as IsolatedWorld).__sesameLoginTarget
}

export function isLoginTarget(field: HTMLInputElement) {
  return (globalThis as IsolatedWorld).__sesameLoginTarget?.has(field) === true
}

export function isFillFocus(field: HTMLInputElement): boolean {
  return (globalThis as IsolatedWorld).__sesameFocusingInput === field
}

function focusForFill(field: HTMLInputElement) {
  const isolated = globalThis as IsolatedWorld
  isolated.__sesameFocusingInput = field
  try {
    try {
      field.focus({ preventScroll: true })
    } catch {
      field.focus()
    }
  } finally {
    delete isolated.__sesameFocusingInput
  }
}

export function setValue(
  field: HTMLInputElement,
  value: string,
  nativeValueSetter: (this: HTMLInputElement, value: string) => void,
  target?: 'login',
  valid?: () => boolean,
): boolean {
  try {
    focusForFill(field)
    if (valid && !valid()) return false
    nativeValueSetter.call(field, value)
    if (target === 'login') {
      const isolated = globalThis as IsolatedWorld
      isolated.__sesameLoginTarget = new WeakSet([field])
    }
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

function clearPending(isolated: IsolatedWorld): void {
  try {
    delete isolated[PENDING_KEY]
  } catch {
    isolated[PENDING_KEY] = undefined
  }
}

function success(usernameFilled: boolean, passwordFilled: boolean): FillOutcome {
  return { ok: true, usernameFilled, passwordFilled }
}

function failure(code: string): FillOutcome {
  return { ok: false, code }
}
