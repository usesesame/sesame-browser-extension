// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fillLoginSurface } from '../../src/content/field-writer'

const origin = 'https://school.example.test'
const token = 'login-fill-token-0123456789'

function render(markup: string): void {
  document.body.innerHTML = markup
  for (const input of Array.from(document.querySelectorAll('input'))) {
    input.getBoundingClientRect = () => ({
      width: 200, height: 30, top: 0, left: 0, right: 200, bottom: 30, x: 0, y: 0, toJSON: () => ({}),
    }) as DOMRect
  }
}

function prepare() {
  return fillLoginSurface(origin, token, null, 'prepare')
}

beforeEach(() => {
  vi.stubGlobal('location', { protocol: 'https:', origin })
  vi.stubGlobal('getComputedStyle', (element: Element) => ({
    display: element instanceof HTMLInputElement && element.type === 'hidden' ? 'none' : 'block',
    visibility: 'visible',
    opacity: '1',
  }))
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('login forms without English sign-in words', () => {
  it('fills a form that holds only a username and a password', () => {
    render(`
      <form action="/" id="main_form" method="post">
        <input class="main_form_input" id="UserName" name="UserName" placeholder="Naudotojo vardas" type="text">
        <input class="main_form_input pwd_field" id="Password" name="Password" placeholder="Slaptažodis" type="password">
        <input id="ReturnUrl" name="ReturnUrl" type="hidden" value="">
        <a class="c_btn submit" href="#"><span>Prisijungti</span></a>
        <a href="/Registracija">Registruokis</a>
      </form>`)

    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: true })
    const credential = { username: 'student.example', password: 'fictional-passphrase' }
    expect(fillLoginSurface(origin, token, credential)).toEqual({ ok: true, usernameFilled: true, passwordFilled: true })
    expect((document.getElementById('UserName') as HTMLInputElement).value).toBe('student.example')
    expect((document.getElementById('Password') as HTMLInputElement).value).toBe('fictional-passphrase')
  })

  it('keeps a remember-me checkbox from blocking the fill', () => {
    render(`
      <form id="entry">
        <input name="user" type="text">
        <input name="secret" type="password">
        <input name="remember" type="checkbox">
      </form>`)

    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: true })
  })

  it('uses the named username and leaves an extra profile field alone', () => {
    render(`
      <form id="profile">
        <input name="user" type="text">
        <input name="display" type="text">
        <input name="secret" type="password">
      </form>`)

    expect(prepare()).toEqual({ ok: true, usernameFilled: true, passwordFilled: true })
  })

  it('allows a lone password field without requiring a username', () => {
    render(`
      <form id="confirm-delete">
        <input name="secret" type="password">
      </form>`)

    expect(prepare()).toEqual({ ok: true, usernameFilled: false, passwordFilled: true })
  })

  it('refuses a two-field form that names itself a registration', () => {
    render(`
      <form id="register">
        <input name="user" type="text">
        <input name="secret" type="password">
      </form>`)

    expect(prepare()).toEqual({ ok: false, code: 'signup-or-password-change' })
  })

  it('leaves a username in a separate section alone', () => {
    render(`
      <section><input name="user" type="text"></section>
      <section><div><input name="secret" type="password"></div></section>`)

    expect(prepare()).toEqual({ ok: true, usernameFilled: false, passwordFilled: true })
  })

  it('keeps form-owned email inputs out of formless password pairs', () => {
    render(`
      <section>
        <form><input name="email" type="email"></form>
        <div><input name="secret" type="password"></div>
      </section>`)

    expect(prepare()).toEqual({ ok: true, usernameFilled: false, passwordFilled: true })
  })
})
