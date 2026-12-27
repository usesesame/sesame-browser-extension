import {
  fillGeneratedRegistration, fillLoginSurface, fillPasswordChangeSurface, inspectLoginSurface, inspectPasswordSurface,
} from '../../src/content/main'
import { findSafeAnchor } from '../../src/content/overlay'
import { pageSurfaceView } from '../../src/popup/page-surfaces'
import type { Prompt } from './cases'

const username = 'mira@harbour.example'
const password = 'fictional-stored-passphrase'
const generated = 'fictional-generated-passphrase'
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

function controls(root: Document | ShadowRoot): Field[] {
  return Array.from(root.querySelectorAll('*')).flatMap(element => {
    if (element.shadowRoot) return controls(element.shadowRoot)
    if (element instanceof HTMLIFrameElement && element.contentDocument) return controls(element.contentDocument)
    return Element.prototype.matches.call(element, 'input, textarea, select') ? [element as Field] : []
  })
}

function inspect() {
  const result = inspectLoginSurface()
  return pageSurfaceView({
    state: 'checked',
    purpose: inspectPasswordSurface(),
    login: result.ok
      ? { state: 'ready', hasUsernameField: result.hasUsernameField, hasPasswordField: result.hasPasswordField }
      : { state: 'unavailable', code: result.code },
  }).kind
}

function prepare(token: string) {
  const login = fillLoginSurface(location.origin, token, null, 'prepare')
  const signup = fillGeneratedRegistration(location.origin, token, null, 'prepare')
  const change = fillPasswordChangeSurface(location.origin, token, null, null, 'prepare')
  return { login, signup, change }
}

function agreement(offer: ReturnType<typeof inspect>, prepared: ReturnType<typeof prepare>) {
  const { login, signup, change } = prepared
  const actions: string[] = []
  if (login.ok) actions.push(login.passwordFilled ? 'login' : login.usernameFilled ? 'username' : 'empty')
  if (signup.ok) actions.push('registration')
  if (change.ok) actions.push('password-change')
  const expected = offer === 'none' || offer === 'ambiguous' ? '' : offer
  if (actions.join() !== expected) return `popup shows ${offer} but preparation allows ${actions.join() || 'nothing'}`
}

function snapshot(fields: Field[], inputs: HTMLInputElement[]) {
  const initial = fields.map(field => ({ field, value: field.value, checked: 'checked' in field && field.checked }))
  return () => initial.flatMap(({ field, value, checked }) => {
    if ('checked' in field && field.checked !== checked) return ['unexpected check']
    if (field.value === value) return []
    const index = field instanceof HTMLInputElement ? inputs.indexOf(field) : -1
    if (field.value === username) return [`${index}=username`]
    if (field.value === password) return [`${index}=stored`]
    if (field.value === generated) return [`${index}=generated`]
    return [`${index}=unexpected`]
  })
}

function prompts(inputs: HTMLInputElement[], issues: Set<string>) {
  return inputs.map((field, index): Prompt => {
    field.focus({ preventScroll: true })
    const kind = findSafeAnchor(field)?.plan.kind ?? null
    if (field.matches(':focus')) {
      const offer = inspect()
      const token = crypto.randomUUID()
      const mismatch = agreement(offer, prepare(token))
      if (mismatch) issues.add(mismatch)
      if ((kind === 'login' || kind === 'username' || kind === 'registration') && kind !== offer) {
        issues.add(`input ${index} shows ${kind} but popup shows ${offer}`)
      }
      fillLoginSurface(location.origin, token, null, 'clear')
      fillGeneratedRegistration(location.origin, token, null, 'clear')
      fillPasswordChangeSurface(location.origin, token, null, null, 'clear')
      field.blur()
    }
    return kind
  })
}

export function probe(focus?: number) {
  const fields = controls(document)
  const inputs = fields.filter(field => field instanceof HTMLInputElement)
  const changes = snapshot(fields, inputs)
  const issues = new Set<string>()
  const prompt = prompts(inputs, issues)
  if (focus !== undefined) {
    inputs[focus].focus()
    if (!inputs[focus].matches(':focus')) throw new Error('Requested input did not receive focus')
  }
  const offers = inspect()
  const token = crypto.randomUUID()
  const prepared = prepare(token)
  const mismatch = agreement(offers, prepared)
  if (mismatch) issues.add(mismatch)
  if (changes().length) issues.add('Inspection or preparation wrote to the page')
  const login = prepared.login.ok ? fillLoginSurface(location.origin, token, {
    username: prepared.login.usernameFilled ? username : '',
    password: prepared.login.passwordFilled ? password : '',
  }) : prepared.login
  const written = changes()
  if (prepared.login.ok && !login.ok) issues.add(`login fill failed with ${login.code}`)
  if (offers === 'login' && !written.some(value => value.endsWith('=stored'))) issues.add('missing stored password')
  if (offers === 'username' && (written.length !== 1 || !written[0].endsWith('=username'))) issues.add('expected only a username')
  if (!login.ok && written.length) issues.add('refused login wrote to the page')
  if (prepared.signup.ok) {
    const result = fillGeneratedRegistration(location.origin, token, generated, 'fill', username)
    if (!result.ok) issues.add(result.code)
  }
  if (prepared.change.ok) {
    const result = fillPasswordChangeSurface(location.origin, token, { username, password }, generated)
    if (!result.ok) issues.add(result.code)
  }
  const final = changes()
  if (offers === 'login' || offers === 'username' || offers === 'registration') {
    for (const write of final) {
      const index = Number.parseInt(write)
      if (prompt[index] !== offers) issues.add(`input ${index} was filled without a matching ${offers} prompt`)
    }
  }
  return { offers, prompt, login: login.ok ? 'fill' : login.code, written, final, issues: Array.from(issues) }
}
