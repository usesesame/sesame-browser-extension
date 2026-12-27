// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editableTable } from '../forms/sign-in'
import { inspectLoginSurface } from '../../src/content/field-detector'
import { fillLoginSurface } from '../../src/content/field-writer'
import { inspectIdentitySurface } from '../../src/content/identity-detector'
import { fillIdentitySurface } from '../../src/content/identity-writer'
import { DEFAULT_MAX_SCAN_NODES } from '../../src/content/input-scan'
import { fillOneTimeCodeSurface } from '../../src/content/one-time-code'
import { formOfField, holdPromptField, readPageForms } from '../../src/content/page-forms'
import { findSafeAnchor } from '../../src/content/overlay'
import { fillPasswordChangeSurface } from '../../src/content/password-change'
import { captureSignupSubmission, captureUpdateSubmission, fillGeneratedRegistration, inspectPasswordSurface } from '../../src/content/registration'

document.head.appendChild(document.createElement('style')).textContent = '[hidden] { display: none }'

const origin = location.origin
const token = 'page-form-approval-token'
const pair = '<form><input type="email"><input type="password"></form>'
const signup = '<form id="signup"><input type="email"><input type="password" autocomplete="new-password"></form>'
const credentials = () => ({ username: 'mira@harbour.example', password: 'made-up-login-password' })
const generated = 'generated-example-password'
const prepare = () => fillLoginSurface(origin, token, null, 'prepare')
const fill = () => fillLoginSurface(origin, token, credentials())
const stale = { ok: false, code: 'stale-document' }

function render(html: string, root: HTMLElement | ShadowRoot = document.body) {
  root.innerHTML = html
  for (const control of root.querySelectorAll('input,button,h1,textarea')) {
    control.getBoundingClientRect = () => new DOMRect(10, 10, 180, 32)
  }
  return Array.from(root.querySelectorAll('input'))
}

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('form selection', () => {
  it('uses the focused form inside an open shadow root and refuses a tie', () => {
    const [, first] = render(pair + '<div></div>')
    const root = document.querySelector('div')!.attachShadow({ mode: 'open' })
    const [username, password] = render(pair, root)
    expect(inspectLoginSurface()).toEqual({ ok: false, code: 'multiple-matches' })
    expect(prepare()).toEqual({ ok: false, code: 'multiple-matches' })
    username.focus()
    expect(findSafeAnchor(username)?.plan.kind).toBe('login')
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(true)
    expect(password.value).toBe(credentials().password)
    expect(first.value).toBe('')
  })

  it('separates sign-in and signup for inspection, fill and save', () => {
    const [, current, email, password] = render(pair + signup)
    expect(inspectPasswordSurface()).toBe('login')
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(true)
    expect(current.value).toBe(credentials().password)
    expect(password.value).toBe('')
    email.focus()
    expect(inspectLoginSurface().ok).toBe(true)
    expect(inspectPasswordSurface()).toBe('registration')
    expect(fillGeneratedRegistration(origin, token, null, 'prepare').ok).toBe(true)
    expect(fillGeneratedRegistration(origin, token, generated, 'fill', credentials().username).ok).toBe(true)
    expect(captureSignupSubmission()).toEqual({ origin, username: credentials().username, password: generated })
  })

  it('uses the submit control, ignores other actions and reads a plain email step', () => {
    const [email, password] = render(`<form class="register">
      <input placeholder="Email"><input type="password" hidden>
      <button type="button">Create account</button><button>Continue</button>
    </form>`)
    expect(findSafeAnchor(email)?.plan.kind).toBe('username')
    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: false })
    expect(fill().ok).toBe(true)
    expect(email.value).toBe(credentials().username)
    expect(password.value).toBe('')
  })
})

describe('reading the fields once', () => {
  it('finds the parts and form of an unlabelled pair without reading any value', () => {
    const [username, current] = render('<form><input><input type="password"></form>')
    const setter = vi.fn()
    vi.spyOn(HTMLInputElement.prototype, 'value', 'set').mockImplementation(setter)
    for (const field of [username, current]) {
      Object.defineProperty(field, 'value', { get() { throw new Error('Value read') } })
    }
    const walk = vi.spyOn(document, 'createTreeWalker')
    const { forms } = readPageForms()
    expect(walk.mock.calls.filter(([root]) => root === document)).toHaveLength(1)
    expect(forms).toHaveLength(1)
    expect(formOfField(forms, current)).toBe(forms[0])
    expect(forms[0].kind).toBe('login')
    expect(forms[0].username).toBe(username)
    expect(forms[0].current).toBe(current)
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(true)
    expect(setter).toHaveBeenCalledTimes(2)
  })

  it.each(['newsletter', 'search', 'coupon', 'contact', 'comment', 'checkout', 'invite'])(
    'never sends a login to a %s form even with a Continue button',
    (name) => {
      const [email] = render(`<form id="${name}"><input type="email"><button>Continue</button></form>`)
      expect(inspectLoginSurface()).toEqual({ ok: false, code: 'no-fields' })
      expect(findSafeAnchor(email)?.plan.kind).not.toBe('username')
      expect(prepare()).toEqual({ ok: false, code: 'no-fields' })
      expect(fill().ok).toBe(false)
      expect(email.value).toBe('')
    },
  )

  it.each(['invitee', 'recipient', 'friend_email', 'coupon', 'search', 'billing_email'])(
    'does not use a %s field for the account on a password step',
    (name) => {
      const [other, password] = render(`<form><input type="email" name="${name}"><input type="password"></form>`)
      expect(prepare()).toEqual({ ok: true, usernameFilled: false, passwordFilled: true })
      expect(fill().ok).toBe(true)
      expect(other.value).toBe('')
      expect(password.value).toBe(credentials().password)
    },
  )

  it.each(['autocomplete="new-password"', 'placeholder="New password"', 'aria-label="Repeat password"', 'name="pass_confirm"'])(
    'refuses a stored password for %s',
    (attributes) => {
      const [field] = render(`<form><input type="password" ${attributes}></form>`)
      expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
      expect(fill().ok).toBe(false)
      expect(field.value).toBe('')
    },
  )

  it('uses the submitting button for an unmarked signup', () => {
    render('<form><input type="email"><input type="password"><button>Crear cuenta</button></form>')
    expect(inspectPasswordSurface()).toBe('registration')
    expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
  })

  it('does not trust class names or properties shadowed by form controls', () => {
    const [email] = render(`<form id="login" class="register confirm_reset">
      <input type="email" name="name"><input type="hidden" name="id">
      <input type="hidden" name="getAttribute"><input type="hidden" name="shadowRoot">
    </form>`)
    const form = email.form!
    for (const name of ['name', 'id', 'shadowRoot']) {
      Object.defineProperty(form, name, { value: email, configurable: true })
    }
    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: false })
    expect(fill().ok).toBe(true)
    expect(email.value).toBe(credentials().username)
  })

  it('bounds label work and treats an unusual id as text', () => {
    const [email] = render('<form><label>Email</label><input><button>Next</button></form>')
    email.id = 'a"]#x,[name="b'
    const label = document.querySelector('label')!
    label.htmlFor = email.id
    label.append(' '.repeat(200_000), 'search')
    Object.defineProperty(label, 'textContent', { get() { throw new Error('Read entire label') } })
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(true)
    expect(email.value).toBe(credentials().username)
  })

  it('leaves unrelated layouts alone for a login prompt and checks visibility again on the next read', () => {
    const [username, password, ...quantities] = render(editableTable)
    const layout = vi.fn(() => new DOMRect(10, 10, 180, 32))
    expect(quantities).toHaveLength(1000)
    for (const field of quantities) field.getBoundingClientRect = layout
    expect(findSafeAnchor(username)?.plan.kind).toBe('login')
    expect(layout).not.toHaveBeenCalled()
    password.form!.style.opacity = '0'
    expect(findSafeAnchor(username)).toBeNull()
    password.form!.style.opacity = '1'
    password.hidden = true
    expect(findSafeAnchor(username)?.plan.kind).toBe('username')
    expect(findSafeAnchor(password)).toBeNull()
  })

  it('checks code ambiguity across different form owners on each prompt lookup', () => {
    const code = '<form><input autocomplete="one-time-code"></form>'
    const [user, , first, second] = render(pair + code + code)
    const layout = vi.spyOn(second, 'getBoundingClientRect')
    expect(findSafeAnchor(user)?.plan.kind).toBe('login')
    expect(layout).not.toHaveBeenCalled()
    expect(findSafeAnchor(first)).toBeNull()
    second.hidden = true
    expect(findSafeAnchor(first)?.plan.kind).toBe('code')
  })

  it('stops at the node budget without using a partial result', () => {
    render(pair)
    const walk = document.createTreeWalker.bind(document)
    const marker = document.createElement('span')
    const fake = walk(document, NodeFilter.SHOW_ELEMENT)
    const next = fake.nextNode.bind(fake)
    const visit = vi.spyOn(fake, 'nextNode').mockImplementation(() => next() ?? marker)
    vi.spyOn(document, 'createTreeWalker').mockReturnValueOnce(fake)
    expect(prepare()).toEqual({ ok: false, code: 'no-fields' })
    expect(visit).toHaveBeenCalledTimes(DEFAULT_MAX_SCAN_NODES + 1)
  })
})

describe('visibility', () => {
  it.each(['opacity:0', 'clip-path:inset(50%)', 'visibility:hidden', 'display:none', 'filter:opacity(0)'])(
    'ignores a new password with %s on its parent',
    (style) => {
      const [email, hidden] = render(`<form id="login"><input type="email"><div style="${style}"><input type="password" autocomplete="new-password"></div></form>`)
      expect(findSafeAnchor(hidden)).toBeNull()
      expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: false })
      expect(fill().ok).toBe(true)
      expect(email.value).toBe(credentials().username)
      expect(hidden.value).toBe('')
    },
  )

  it.each([[-500, 10, false], [10, -500, false], [10, 5000, true]])('checks scroll reach at %i,%i', (x, y, visible) => {
    const [field] = render('<input type="password">')
    field.getBoundingClientRect = () => new DOMRect(x, y, 150, 30)
    expect(prepare().ok).toBe(visible)
  })
})

describe('binding an approval', () => {
  it('allows the same form to be drawn again, then consumes the approval', () => {
    render(pair)
    expect(prepare().ok).toBe(true)
    const [, password] = render(pair)
    expect(fill().ok).toBe(true)
    expect(password.value).toBe(credentials().password)
    expect(fill()).toEqual(stale)
  })

  it('refuses another identical form even when focus moves to it', () => {
    const fields = render(pair + pair)
    fields[0].focus()
    expect(prepare().ok).toBe(true)
    fields[2].focus()
    expect(fill()).toEqual(stale)
    expect(fields.every((input) => !input.value)).toBe(true)
  })

  it.each(['password', 'username', 'kind'])('writes nothing after the %s part changes', (part) => {
    const [username, password] = render(pair)
    expect(prepare().ok).toBe(true)
    if (part === 'password') password.type = 'text'
    if (part === 'username') username.hidden = true
    if (part === 'kind') password.autocomplete = 'new-password'
    expect(fill()).toEqual(stale)
    expect([username.value, password.value]).toEqual(['', ''])
  })

  it('refuses changed signup targets and a swap of current and new passwords', () => {
    const [email, password] = render(signup)
    expect(fillGeneratedRegistration(origin, token, null, 'prepare').ok).toBe(true)
    email.name = 'invite'
    expect(fillGeneratedRegistration(origin, token, generated, 'fill', credentials().username)).toMatchObject(stale)
    expect([email.value, password.value]).toEqual(['', ''])

    const [current, next] = render('<form><input type="password" autocomplete="current-password"><input type="password" autocomplete="new-password"></form>')
    expect(fillPasswordChangeSurface(origin, token, null, null, 'prepare').ok).toBe(true)
    next.autocomplete = 'current-password'
    current.autocomplete = 'new-password'
    expect(fillPasswordChangeSurface(origin, token, credentials(), generated)).toMatchObject(stale)
    expect([current.value, next.value]).toEqual(['', ''])
  })

  it.each(['focus', 'input', 'change'])('checks the password again after a %s handler', (event) => {
    const [username, password] = render(pair)
    expect(prepare().ok).toBe(true)
    const trigger = event === 'focus' ? password : username
    trigger.addEventListener(event, () => { password.autocomplete = 'new-password' })
    expect(fill().ok).toBe(false)
    expect(password.value).toBe('')
  })

  it('stops if focus moves a generated password target to another document', () => {
    const [, password] = render(signup)
    expect(fillGeneratedRegistration(origin, token, null, 'prepare').ok).toBe(true)
    const other = document.implementation.createHTMLDocument('Elsewhere')
    password.addEventListener('focus', () => other.body.append(password))
    expect(fillGeneratedRegistration(origin, token, generated).ok).toBe(false)
    expect(password.value).toBe('')
  })

  it('checks the origin and document token before looking at the page', () => {
    const walk = vi.spyOn(document, 'createTreeWalker')
    expect(fillLoginSurface('https://elsewhere.example', token, null, 'prepare')).toEqual({ ok: false, code: 'origin-mismatch' })
    expect(fillLoginSurface(origin, 'invalid', null, 'prepare')).toEqual(stale)
    expect(fillLoginSurface(origin, token + 'wrong', credentials())).toEqual(stale)
    expect(walk).not.toHaveBeenCalled()
  })
})

describe('identity and credentials', () => {
  it.each([
    ['one login', pair],
    ['two equal logins', pair + pair],
    ['an email step', '<form id="login"><input type="email"></form>'],
    ['a password change', '<form><input type="email"><input type="password" autocomplete="current-password"><input type="password" autocomplete="new-password"></form>'],
  ])('keeps identity out of %s', (_, html) => {
    const [email] = render(html)
    expect(inspectIdentitySurface()).toEqual({ ok: false, code: 'no-fields' })
    expect(findSafeAnchor(email)?.plan.identityFields ?? []).toEqual([])
    expect(fillIdentitySurface(origin, token, null, 'prepare')).toEqual({ ok: false, code: 'no-fields' })
    expect(email.value).toBe('')
  })

  it('only offers and fills the signup identity beside a sign-in', () => {
    const [login, , email] = render(pair + signup)
    expect(findSafeAnchor(login)?.plan.identityFields).toEqual([])
    expect(findSafeAnchor(email)?.plan.identityFields).toEqual(['email'])
    login.focus()
    expect(inspectIdentitySurface().ok).toBe(false)
    email.focus()
    expect(inspectIdentitySurface()).toMatchObject({ ok: true, fields: ['email'] })
    expect(fillIdentitySurface(origin, token, null, 'prepare').ok).toBe(true)
    expect(fillIdentitySurface(origin, token, { email: credentials().username }).ok).toBe(true)
    expect(login.value).toBe('')
    expect(email.value).toBe(credentials().username)
  })

  it('withholds an approved identity if the form turns into a login', () => {
    const [email, password] = render(signup)
    expect(fillIdentitySurface(origin, token, null, 'prepare').ok).toBe(true)
    email.form!.id = 'login'
    password.autocomplete = 'current-password'
    expect(fillIdentitySurface(origin, token, { email: credentials().username }).ok).toBe(false)
    expect(email.value).toBe('')
  })
})

describe('separate and changing surfaces', () => {
  it('keeps independent formless pairs apart', () => {
    const block = '<div><div><input type="email"></div><div><input type="password"></div></div>'
    const fields = render(block + block)
    expect(prepare()).toEqual({ ok: false, code: 'multiple-matches' })
    fields[2].focus()
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(true)
    expect(fields.map((field) => field.value)).toEqual(['', '', credentials().username, credentials().password])
  })

  it('uses the owner of external controls and the action of an email step', () => {
    const [username] = render('<form id="member" action="/sign-in"></form><input form="member" type="email">')
    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: false })
    expect(fill().ok).toBe(true)
    expect(username.value).toBe(credentials().username)
  })

  it('does not retarget an approval when the focused form disappears', () => {
    const fields = render(pair + pair)
    fields[0].focus()
    expect(prepare().ok).toBe(true)
    fields[0].form!.remove()
    expect(fill()).toEqual(stale)
    expect(fields.every((input) => !input.value)).toBe(true)
  })

  it('refuses malformed phases before reading the form', () => {
    render(pair)
    const walk = vi.spyOn(document, 'createTreeWalker')
    expect(fillLoginSurface(origin, token, credentials(), 'invalid' as 'fill')).toEqual(stale)
    expect(walk).not.toHaveBeenCalled()
  })

  it('stops if an event reveals a password as text', () => {
    const [username, password] = render(pair)
    username.addEventListener('input', () => { password.type = 'text' })
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(false)
    expect(password.value).toBe('')
  })
})

describe('sign-in evidence', () => {
  it.each(['Se connecter', 'Accedi', 'Prisijungti', 'تسجيل الدخول', 'ログイン', 'Войти'])(
    'recognizes an email step by the %s action', (action) => {
      const [email] = render(`<form><input type="email"><button>${action}</button></form>`)
      expect(findSafeAnchor(email)?.plan.kind).toBe('username')
      expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: false })
    },
  )

  it.each([
    ['Sign in', '<button disabled type="submit">Continue</button><button>Sign up</button>'],
    ['Welcome', '<button>Sign up</button><button type="submit">Next</button>'],
    ['Welcome', '<button>Continue</button><button>Create account</button>'],
    ['Log in or sign up', '<button>Continue</button>'],
    ['Sign up or log in', '<button>Next</button>'],
  ])('recognizes the email step under %s with %s', (heading, buttons) => {
    const [email] = render(`<h1>${heading}</h1><form><input type="email">${buttons}</form>`)
    expect(findSafeAnchor(email)?.plan.kind).toBe('username')
    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: false })
    expect(fill().ok).toBe(true)
    expect(email.value).toBe(credentials().username)
  })

  it.each([
    ['Sign up', '<button>Continue</button><a href="/login">Sign in</a>'],
    ['Welcome', '<button type="submit">Create account</button><button>Sign in</button>'],
    ['Log in or sign up', '<button>Sign up</button>'],
  ])('keeps signup under %s with %s separate from sign in', (heading, buttons) => {
    const [email] = render(`<h1>${heading}</h1><form><input type="email">${buttons}</form>`)
    expect(prepare()).toEqual({ ok: false, code: 'no-fields' })
    expect(email.value).toBe('')
    const [, password] = render(`<h1>${heading}</h1><form><input type="email"><input type="password">${buttons}</form>`)
    expect(inspectPasswordSurface()).toBe('registration')
    expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
    expect(fill().ok).toBe(false)
    expect(password.value).toBe('')
  })

  it('keeps a login together when a separate fieldset also collects email', () => {
    const [username, password, other] = render(`<form>
      <fieldset><input name="username"><input type="password"><button>Sign in</button></fieldset>
      <fieldset><input type="email"><button type="button">Join</button></fieldset>
    </form>`)
    expect(findSafeAnchor(username)?.plan.kind).toBe('login')
    expect(findSafeAnchor(other)?.plan.kind).toBe('identity')
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(true)
    expect(username.value).toBe(credentials().username)
    expect(password.value).toBe(credentials().password)
    expect(other.value).toBe('')
    username.focus()
    expect(inspectIdentitySurface()).toEqual({ ok: false, code: 'no-fields' })
    expect(fillIdentitySurface(origin, token, null, 'prepare').ok).toBe(false)
    other.focus()
    expect(prepare()).toEqual({ ok: false, code: 'no-fields' })
    expect(inspectIdentitySurface()).toMatchObject({ ok: true, fields: ['email'] })
    expect(fillIdentitySurface(origin, token, null, 'prepare').ok).toBe(true)
    expect(fillIdentitySurface(origin, token, { email: 'reader@harbour.example' }).ok).toBe(true)
    expect(other.value).toBe('reader@harbour.example')
    expect(username.value).toBe(credentials().username)
  })

  it('keeps related fields together across fieldsets', () => {
    render(`<form><fieldset><input type="email"></fieldset>
      <fieldset><input type="password"></fieldset><button>Sign in</button></form>`)
    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: true })
    render(`<form><fieldset><input type="email"><input type="password"></fieldset>
      <fieldset><input type="password"></fieldset><button>Continue</button></form>`)
    expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
  })

  it('keeps the signup email and submit action in a separate fieldset with their password', () => {
    const [, password, email] = render(`<form>
      <fieldset><input name="username"><input type="password"></fieldset>
      <fieldset><input type="email"><button>Create account</button></fieldset>
    </form>`)
    expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
    expect(fillGeneratedRegistration(origin, token, null, 'prepare').ok).toBe(true)
    expect(fillGeneratedRegistration(origin, token, generated, 'fill', credentials().username).ok).toBe(true)
    expect(email.value).toBe(credentials().username)
    expect(password.value).toBe(generated)
  })

  it('associates a heading with the only form inside nested open shadow roots', () => {
    render('<h1>Log in</h1><div></div>')
    const outer = document.querySelector('div')!.attachShadow({ mode: 'open' })
    outer.innerHTML = '<div></div>'
    const inner = outer.querySelector('div')!.attachShadow({ mode: 'open' })
    const [email] = render('<form><input type="email" autocomplete="username"></form>', inner)
    expect(findSafeAnchor(email)?.plan.kind).toBe('username')
    expect(prepare().ok).toBe(true)
    expect(fill().ok).toBe(true)
    expect(email.value).toBe(credentials().username)
  })

  it('does not use a heading from another section for a shadow form', () => {
    render('<section><h1>Log in</h1></section><div></div>')
    const root = document.querySelector('div')!.attachShadow({ mode: 'open' })
    render('<form><input type="email"></form>', root)
    expect(prepare()).toEqual({ ok: false, code: 'no-fields' })
  })

  it.each(['短信验证码', '簡訊驗證碼'])('keeps %s separate from the phone number', (label) => {
    const [phone, code] = render(`<form><input type="tel"><input type="tel" placeholder="${label}"></form>`)
    expect(findSafeAnchor(phone)?.plan.kind).toBe('identity')
    expect(findSafeAnchor(code)?.plan.kind).toBe('code')
    expect(prepare()).toEqual({ ok: false, code: 'no-fields' })
    expect(fillIdentitySurface(origin, token, null, 'prepare').ok).toBe(true)
    expect(fillIdentitySurface(origin, token, { phone: '5550100' }).ok).toBe(true)
    expect(code.value).toBe('')
    expect(fillOneTimeCodeSurface(origin, token, null, 'prepare').ok).toBe(true)
    expect(fillOneTimeCodeSurface(origin, token, '123456').ok).toBe(true)
    expect(phone.value).toBe('5550100')
    expect(code.value).toBe('123456')
  })

  it('ignores a link and a submit control with a separate destination', () => {
    render(`<form action="/login"><input type="email"><input type="password">
      <button formaction="/register">Create account</button>
      <a href="/reset">Reset password</a><button>Sign in</button></form>`)
    expect(prepare().ok).toBe(true)
  })

  it('keeps a prompt on its signup while a format choice has the focus', () => {
    const [username, , email] = render(pair + signup)
    const release = holdPromptField(email)
    try {
      expect(inspectPasswordSurface()).toBe('registration')
      username.focus()
      expect(prepare().ok).toBe(false)
    } finally {
      release()
    }
    expect(inspectPasswordSurface()).toBe('login')
  })

  it('rejects a conflicting password role and excessive autocomplete tokens', () => {
    const [field] = render('<input type="password" name="confirm_password" autocomplete="current-password">')
    expect(prepare().ok).toBe(false)
    field.name = 'password'
    field.setAttribute('autocomplete', ' '.repeat(600) + 'new-password')
    expect(prepare().ok).toBe(false)
  })

  it('saves only the new password on the selected change form', () => {
    const [previous, next] = render(`<form><input type="password" autocomplete="current-password">
      <input type="password" autocomplete="new-password"></form>${pair}`)
    previous.value = credentials().password
    next.value = generated
    previous.focus()
    expect(captureUpdateSubmission()).toEqual({ origin, username: '', password: generated })
    expect(captureSignupSubmission()).toBeNull()
  })
})
