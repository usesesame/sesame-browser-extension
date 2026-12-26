// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cardFieldsForAutocomplete } from '../../src/content/card-fields'
import { inspectLoginSurface } from '../../src/content/field-detector'
import { fillLoginSurface } from '../../src/content/field-writer'
import { identityFieldForInput } from '../../src/content/identity-fields'
import { findSafeAnchor } from '../../src/content/overlay'
import { readPageForms } from '../../src/content/page-forms'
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
  document.body.innerHTML = '<form><input type="email"><input type="password"><button>Continue</button></form><aside></aside>'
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
  return { email, password, obscure(field: Element | null) { obscured = field } }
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
