// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cardFieldsForAutocomplete } from '../../src/content/card-fields'
import { inspectLoginSurface } from '../../src/content/field-detector'
import { fillLoginSurface } from '../../src/content/field-writer'
import { identityFieldForInput, identityTargetsInSurface } from '../../src/content/identity-fields'
import { findSafeAnchor } from '../../src/content/overlay'
import { readPageForms } from '../../src/content/page-forms'
import { fillPasswordChangeSurface, normalizePasswordChangeOutcome } from '../../src/content/password-change'
import { fillGeneratedRegistration, normalizeRegistrationOutcome } from '../../src/content/registration'
import { isVisibleInput } from '../../src/shared/dom'
import { failureForTitle, failureMessage, fillMessage } from '../../src/shared/fill-messages'
import { normalizeFillOutcome } from '../../src/protocol/fill'

const token = 'example-document-token'
const prepare = () => fillLoginSurface(location.origin, token, null, 'prepare')
const fill = () => fillLoginSurface(location.origin, token, { username: 'mira@harbour.example', password: 'made-up-password' })
const covered = { ok: false, code: 'field-covered' }

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
  Reflect.deleteProperty(document, 'elementFromPoint')
  Reflect.deleteProperty(document.documentElement, 'clientWidth')
  Reflect.deleteProperty(document.documentElement, 'clientHeight')
})

function login() {
  document.body.innerHTML = '<form><input type="email"><input type="password"><button>Sign in</button></form><aside></aside>'
  const [email, password] = document.querySelectorAll('input')
  const cover = document.querySelector('aside')!
  const button = document.querySelector('button')!
  email.getBoundingClientRect = () => new DOMRect(10, 10, 160, 30)
  password.getBoundingClientRect = () => new DOMRect(10, 60, 160, 30)
  button.getBoundingClientRect = () => new DOMRect(10, 110, 160, 30)
  Object.defineProperties(document.documentElement, {
    clientWidth: { value: 800, configurable: true },
    clientHeight: { value: 600, configurable: true },
  })
  let obscured: Element | null = null
  document.elementFromPoint = (_, y) => {
    const field = y < 50 ? email : y < 100 ? password : button
    return field === obscured ? cover : field
  }
  return { email, password, button, obscure(field: Element | null) { obscured = field } }
}

it.each(['email', 'password'] as const)('keeps a covered %s in the login but writes neither field', part => {
  const page = login()
  page.obscure(page[part])
  expect(inspectLoginSurface()).toMatchObject({ ok: true, hasUsernameField: true, hasPasswordField: true })
  expect(findSafeAnchor(page[part])).toBeNull()
  expect(findSafeAnchor(part === 'email' ? page.password : page.email)?.plan.kind).toBe('login')
  expect(prepare()).toEqual(covered)
  expect(fill().ok).toBe(false)
  expect([page.email.value, page.password.value]).toEqual(['', ''])
  page.obscure(null)
  expect(prepare().ok).toBe(true)
  expect(fill().ok).toBe(true)
})

it('rejects a cover added during approval before writing the username', () => {
  const page = login()
  expect(prepare().ok).toBe(true)
  page.obscure(page.password)
  expect(fill()).toEqual(covered)
  expect([page.email.value, page.password.value]).toEqual(['', ''])
  page.obscure(null)
  expect(fill()).toEqual({ ok: false, code: 'stale-document' })
})

it('shows the same covered field message in the popup, prompt and toolbar', () => {
  const message = 'Close what covers the form, then try again.'
  expect(normalizeFillOutcome(covered)).toEqual(covered)
  expect(normalizeFillOutcome({ ...covered, extra: true })).toEqual({ ok: false, code: 'invalid-outcome' })
  expect(failureMessage(covered)).toBe(message)
  expect(fillMessage(covered)).toBe(message)
  expect(failureForTitle(message)).toEqual({ code: covered.code })
})

it('allows exactly 256 ancestors and stops before reading a very deep form', () => {
  const input = document.createElement('input')
  input.type = 'password'
  input.getBoundingClientRect = () => new DOMRect(10, 10, 160, 30)
  let parent = document.body
  for (let i = 0; i < 254; i++) parent = parent.appendChild(document.createElement('div'))
  parent.append(input)
  expect(isVisibleInput(input)).toBe(true)
  parent = parent.appendChild(document.createElement('div'))
  parent.append(input)
  expect(isVisibleInput(input)).toBe(false)
  for (let i = 0; i < 512; i++) parent = parent.appendChild(document.createElement('div'))
  parent.append(input)
  expect(readPageForms().forms).toHaveLength(0)
})

it.each(['constructor', '__proto__'])('ignores inherited autocomplete key %s for cards and identities', key => {
  const input = document.createElement('input')
  input.setAttribute('autocomplete', key)
  expect(cardFieldsForAutocomplete(key)).toEqual([])
  expect(identityFieldForInput(input)).toBeUndefined()
  input.setAttribute('autocomplete', key + ' email')
  expect(identityFieldForInput(input)).toBe('email')
  expect(cardFieldsForAutocomplete(key + ' cc-number')).toEqual(['number'])
})

const coveredResult = { version: 1, ...covered }
const generated = 'fictional-generated-passphrase'
const prepareSignup = () => fillGeneratedRegistration(location.origin, token, null, 'prepare')
const prepareChange = () => fillPasswordChangeSurface(location.origin, token, null, null, 'prepare')

it('refuses preparation for a signup with its email covered', () => {
  const page = login()
  page.password.autocomplete = 'new-password'
  page.obscure(page.email)
  expect(prepareSignup()).toEqual(coveredResult)
})

it('rejects a cover over the signup email during approval even when only generating a password', () => {
  const page = login()
  page.password.autocomplete = 'new-password'
  expect(prepareSignup().ok).toBe(true)
  page.obscure(page.email)
  expect(fillGeneratedRegistration(location.origin, token, generated)).toEqual(coveredResult)
  expect(page.password.value).toBe('')
})

it('refuses preparation for a password change with its current password covered', () => {
  const page = login()
  page.email.type = 'password'
  page.email.autocomplete = 'current-password'
  page.password.autocomplete = 'new-password'
  page.obscure(page.email)
  expect(prepareChange()).toEqual(coveredResult)
})

it('keeps identity out of a signup with a covered email', () => {
  const page = login()
  page.password.autocomplete = 'new-password'
  page.obscure(page.email)
  expect(identityTargetsInSurface(page.email).targets).toEqual([])
})

it('preserves field-covered for signup', () => {
  expect(normalizeRegistrationOutcome(coveredResult)).toEqual(coveredResult)
})

it('preserves field-covered for password change', () => {
  expect(normalizePasswordChangeOutcome(coveredResult)).toEqual(coveredResult)
})

it.each([
  ['left of', 5, 120], ['right of', 350, 120], ['above', 120, 5], ['below', 120, 350],
] as const)('rejects a field %s the scrollable range', (_, x, y) => {
  document.body.innerHTML = '<div style="overflow:auto"><input></div>'
  const field = document.querySelector('input')!
  const panel = field.parentElement!
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 100, 100))
  Object.defineProperties(panel, { scrollWidth: { value: 200 }, scrollHeight: { value: 200 } })
  field.getBoundingClientRect = () => new DOMRect(x, y, 30, 30)
  expect(isVisibleInput(field)).toBe(false)
  field.getBoundingClientRect = () => new DOMRect(250, 250, 30, 30)
  expect(isVisibleInput(field)).toBe(true)
})

it('ignores a covered birthday when classifying a login', () => {
  const page = login()
  page.email.type = 'date'
  page.email.name = 'birthDate'
  page.obscure(page.email)
  expect(prepare()).toEqual({ ok: true, usernameFilled: false, passwordFilled: true })
})

it('excludes a covered field from identity targets on an unrelated form', () => {
  const page = login()
  page.password.remove()
  page.button.remove()
  page.obscure(page.email)
  expect(identityTargetsInSurface().targets).toEqual([])
})

it.each(['autocomplete', 'label', 'repeat'])('retains a covered new password marked by %s', part => {
  const page = login()
  page.button.textContent = 'Next'
  if (part === 'autocomplete') page.password.autocomplete = 'new-password'
  else page.password.placeholder = part === 'label' ? 'New password' : 'Repeat password'
  page.obscure(page.password)
  expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
  expect(prepareSignup()).toEqual(coveredResult)
  expect(identityTargetsInSurface().targets).toEqual([])
  expect([page.email.value, page.password.value]).toEqual(['', ''])
})

it('retains a covered repeat beside an unmarked password', () => {
  const page = login()
  page.email.type = 'password'
  page.password.placeholder = 'Again'
  page.button.textContent = 'Continue'
  page.obscure(page.password)
  expect(readPageForms().forms[0].newPasswords).toHaveLength(2)
  expect(prepareSignup()).toEqual(coveredResult)
})

it('a login name prevents a covered password from becoming an email step', () => {
  const page = login()
  page.button.textContent = 'Next'
  page.email.form!.name = 'login'
  page.obscure(page.password)
  expect(prepare()).toEqual(covered)
})

it('uses the document root even when a named image shadows it', () => {
  const page = login()
  page.obscure(page.password)
  const image = document.createElement('img')
  try {
    Object.defineProperty(document, 'documentElement', { value: image, configurable: true })
    expect(prepare()).toEqual(covered)
  } finally {
    Reflect.deleteProperty(document, 'documentElement')
  }
})

it('checks visibility only for buttons with an action', () => {
  const page = login()
  const check = vi.fn(() => new DOMRect(10, 110, 160, 30))
  for (let i = 0; i < 50; i++) {
    const button = document.createElement('button')
    button.textContent = 'Show'
    button.getBoundingClientRect = check
    page.button.after(button)
  }
  expect(readPageForms(page.email).forms[0].kind).toBe('login')
  expect(check).not.toHaveBeenCalled()
})

it('bounds button visibility checks and keeps the signup nearest after the password', () => {
  const page = login()
  const check = vi.fn(() => new DOMRect(10, 110, 160, 30))
  const otherButtons = '<button>Continue</button>'.repeat(100)
  page.email.insertAdjacentHTML('beforebegin', otherButtons)
  page.button.textContent = 'Sign up'
  page.button.insertAdjacentHTML('afterend', otherButtons)
  for (const button of document.querySelectorAll('button')) button.getBoundingClientRect = check
  expect(readPageForms().forms[0].kind).toBe('registration')
  expect(check.mock.calls.length).toBeLessThanOrEqual(8)
})

it('bounds button visibility checks across the page', () => {
  document.body.innerHTML = '<form><input type="email"><button>Next</button></form>'.repeat(100)
  const check = vi.fn(() => new DOMRect(10, 110, 160, 30))
  for (const input of document.querySelectorAll('input')) input.getBoundingClientRect = () => new DOMRect(10, 10, 160, 30)
  for (const button of document.querySelectorAll('button')) button.getBoundingClientRect = check
  const active = document.querySelectorAll('input')[99]
  active.focus()
  const { forms } = readPageForms()
  expect(forms[0].kind).toBe('username')
  expect(forms[99].kind).toBe('username')
  expect(check.mock.calls.length).toBeLessThanOrEqual(64)
})

it('does not inspect the layout of an input button with no action words', () => {
  const page = login()
  const toggle = document.createElement('input')
  toggle.type = 'submit'
  toggle.setAttribute('value', 'Show')
  toggle.getBoundingClientRect = vi.fn(() => new DOMRect(10, 110, 160, 30))
  page.button.before(toggle)
  expect(readPageForms().forms[0].kind).toBe('login')
  expect(toggle.getBoundingClientRect).not.toHaveBeenCalled()
})

it('rejects a covered new password on an email form named login', () => {
  const page = login()
  page.email.form!.id = 'login'
  page.button.textContent = 'Next'
  page.password.autocomplete = 'new-password'
  page.obscure(page.password)
  expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
  expect(prepareSignup()).toEqual(coveredResult)
  expect(page.email.value).toBe('')
})

it('keeps a clear login submit before a long list of row actions', () => {
  const page = login()
  page.button.insertAdjacentHTML('afterend', '<button>Edit</button>'.repeat(100))
  expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: true })
})
