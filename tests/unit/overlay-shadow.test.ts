// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachInlineButton, overlayHost } from '../../src/content/overlay'
import { captureShadow, promptShown } from './overlay-fixtures'

function layout(input: HTMLInputElement): void {
  input.getBoundingClientRect = () => ({
    width: 200, height: 30, top: 0, left: 0, right: 200, bottom: 30, x: 0, y: 0, toJSON: () => ({}),
  }) as DOMRect
}

function openShadowRoot(parent: ParentNode): ShadowRoot {
  const host = document.createElement('div')
  parent.append(host)
  return host.attachShadow({ mode: 'open' })
}

function addLoginForm(root: ShadowRoot): { password: HTMLInputElement } {
  const form = document.createElement('form')
  const username = document.createElement('input')
  username.type = 'email'
  username.autocomplete = 'username'
  const password = document.createElement('input')
  password.type = 'password'
  password.autocomplete = 'current-password'
  form.append(username, password)
  root.append(form)
  layout(username)
  layout(password)
  return { password }
}

function baseOptions() {
  return {
    onFillRequest: vi.fn(),
    onConnectionCheck: vi.fn(),
    onOpenDesktop: vi.fn(),
    onFillIdentityRequest: vi.fn(),
    onFillCardRequest: vi.fn(),
    onFillOneTimeCodeRequest: vi.fn(),
  }
}

beforeEach(() => {
  vi.stubGlobal('getComputedStyle', () => ({ display: 'block', visibility: 'visible', opacity: '1', getPropertyValue: () => '' }))
  overlayHost()?.remove()
  document.body.innerHTML = ''
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function visibleButtonLabels(roots: ShadowRoot[]): string[] {
  return roots.flatMap((root) => [...root.querySelectorAll('button')])
    .filter((button) => !button.hidden)
    .map((button) => button.textContent ?? '')
}

describe('the inline control follows open shadow roots', () => {
  it('shows the control for a password field inside nested shadow roots', () => {
    const roots = captureShadow()
    const second = openShadowRoot(openShadowRoot(document.body))
    const { password } = addLoginForm(second)

    const detach = attachInlineButton(baseOptions())
    password.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))

    expect(visibleButtonLabels(roots)).toContain('Fill with Sesame')
    detach()
  })

  it('keeps the keyhole local and dismisses without requesting a fill', () => {
    const roots = captureShadow()
    const { password } = addLoginForm(openShadowRoot(document.body))
    const actions = baseOptions()
    const detach = attachInlineButton(actions)
    try {
      password.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
      const mark = roots.find(root => root.querySelector('.mark'))?.querySelector('.mark')
      expect(mark?.getAttribute('aria-hidden')).toBe('true')
      expect(Array.from(mark?.querySelectorAll('svg path') ?? [], part => part.getAttribute('fill'))).toEqual(['#23372A', '#395642', '#2E4735'])
      expect(mark?.querySelector('img, image, use, [href], [src]')).toBeNull()
      expect(promptShown(overlayHost())).toBe(true)
      password.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }))
      expect(promptShown(overlayHost())).toBe(false)
      expect(actions.onFillRequest).not.toHaveBeenCalled()
    } finally {
      detach()
    }
  })

  it('shows the code control for a one-time-code field inside nested shadow roots', () => {
    const roots = captureShadow()
    const second = openShadowRoot(openShadowRoot(document.body))
    const code = document.createElement('input')
    code.type = 'text'
    code.autocomplete = 'one-time-code'
    code.inputMode = 'numeric'
    second.append(code)
    layout(code)

    const detach = attachInlineButton(baseOptions())
    code.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))

    expect(visibleButtonLabels(roots)).toContain('Fill code')
    detach()
  })

  it('hides when the focused shadow field is disabled', async () => {
    captureShadow()
    const root = openShadowRoot(document.body)
    const { password } = addLoginForm(root)

    const detach = attachInlineButton(baseOptions())
    password.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    expect(promptShown(overlayHost())).toBe(true)

    password.disabled = true
    await vi.waitFor(() => expect(promptShown(overlayHost())).toBe(false))
    detach()
  })
})
