// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isFillFocus, setValue } from '../../src/content/field-writer'
import { attachInlineButton, overlayHost, showFillStatus } from '../../src/content/overlay'
import { captureShadow, giveInputsLayout, promptShown } from './overlay-fixtures'
import { stubVisibilityObserver, trustedClick, visibilityObserver } from './release-visibility-stub'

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

function statusText(roots: ShadowRoot[]): string {
  return roots.flatMap((root) => [...root.querySelectorAll('[role="status"]')])
    .map((node) => node.textContent ?? '')
    .join('')
}

describe('the overlay status entry point', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    overlayHost()?.remove()
    document.body.innerHTML = ''
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function loginForm(onFillRequest: () => unknown = vi.fn()) {
    stubVisibilityObserver()
    const roots = captureShadow()
    document.body.innerHTML = '<input autocomplete="username" /><input type="password" />'
    giveInputsLayout()
    const detach = attachInlineButton({ ...baseOptions(), onFillRequest })
    const [username, password] = document.querySelectorAll('input')
    username.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    const button = roots[0].querySelector<HTMLButtonElement>('.fill')!
    return { detach, roots, button, password }
  }

  it('replaces the login action with a brief status that lets clicks reach the page', async () => {
    const { roots, button, detach } = loginForm(vi.fn().mockResolvedValue({ state: 'filled', matchKind: 'exact' }))
    try {
      await vi.waitFor(() => expect(button.disabled).toBe(false))
      trustedClick(button)
      await vi.waitFor(() => expect(statusText(roots)).toBe('Filled!'))
      expect(button.hidden).toBe(true)
      expect(roots[0].querySelector<HTMLElement>('.card')!.style.pointerEvents).toBe('none')
    } finally {
      detach()
    }
  })

  it('automatically clears a confirmation and keeps the prompt dismissed on page changes', async () => {
    vi.useFakeTimers()
    const { detach, password } = loginForm()
    try {
      expect(setValue(password, 'example', () => {}, 'login')).toBe(true)
      expect(showFillStatus({ state: 'filled', matchKind: 'exact' })).toBe(true)
      await vi.advanceTimersByTimeAsync(2200)
      expect(promptShown(overlayHost())).toBe(true)
      await vi.advanceTimersByTimeAsync(800)
      document.body.append(document.createElement('span'))
      await vi.advanceTimersByTimeAsync(10)
      expect(promptShown(overlayHost())).toBe(false)
    } finally {
      detach()
    }
  })

  it('keeps the edited field available after the old confirmation timer would expire', async () => {
    vi.useFakeTimers()
    const { roots, button, password, detach } = loginForm()
    try {
      expect(setValue(password, 'example', () => {}, 'login')).toBe(true)
      expect(showFillStatus({ state: 'filled', matchKind: 'exact' })).toBe(true)
      const edit = new InputEvent('input', { bubbles: true, composed: true })
      Object.defineProperty(edit, 'isTrusted', { value: true })
      password.dispatchEvent(edit)
      expect(statusText(roots)).toBe('')
      expect(button.hidden).toBe(false)
      expect(button.disabled).toBe(true)
      expect(roots[0].querySelector<HTMLElement>('.card')!.style.pointerEvents).not.toBe('none')
      await vi.advanceTimersByTimeAsync(3000)
      expect(promptShown(overlayHost())).toBe(true)
    } finally {
      detach()
    }
  })

  it.each(['focus', 'warning'])('cancels the old confirmation on a new %s', async (next) => {
    vi.useFakeTimers()
    const { detach, roots, password, button } = loginForm()
    try {
      expect(setValue(password, 'example', () => {}, 'login')).toBe(true)
      expect(showFillStatus({ state: 'filled', matchKind: 'exact' })).toBe(true)
      expect(button.hidden).toBe(true)
      if (next === 'focus') document.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      else showFillStatus({ state: 'unavailable', code: 'lookalike-domain' })
      await vi.advanceTimersByTimeAsync(5000)
      expect(promptShown(overlayHost())).toBe(true)
      expect(roots[0].querySelector<HTMLElement>('.card')!.style.pointerEvents).not.toBe('none')
      expect(button.hidden).toBe(false)
      if (next === 'warning') expect(statusText(roots)).toContain('Check the address bar')
      else expect(statusText(roots)).toBe('')
    } finally {
      detach()
    }
  })

  it.each(['code', 'username', 'warning', 'replay'])('rejects a relayed login success after %s', (change) => {
    const { roots, password, detach } = loginForm()
    const result = { state: 'filled', matchKind: 'exact' }
    try {
      const code = document.createElement('input')
      code.autocomplete = 'one-time-code'
      document.body.append(code)
      giveInputsLayout()
      if (change === 'code') password.addEventListener('input', () => code.focus())
      expect(setValue(password, 'example', () => {}, 'login')).toBe(true)
      if (change === 'username') document.querySelector('input')!.focus()
      if (change === 'warning') expect(showFillStatus({ state: 'unavailable', code: 'lookalike-domain' })).toBe(true)
      if (change === 'replay') expect(showFillStatus(result)).toBe(true)
      expect(showFillStatus(result)).toBe(false)
      if (change === 'code') expect(roots[0].querySelector<HTMLButtonElement>('.code')!.hidden).toBe(false)
      if (change === 'warning') expect(statusText(roots)).toContain('Check the address bar')
      if (change !== 'replay') expect(statusText(roots)).not.toContain('Filled!')
    } finally {
      detach()
    }
  })

  it('clears the fill focus marker even when focus fails', () => {
    const field = document.createElement('input')
    const focus = vi.spyOn(field, 'focus').mockImplementation(() => { throw new Error('interrupted') })
    const setter = vi.fn()
    expect(setValue(field, 'example', setter)).toBe(false)
    expect(focus).toHaveBeenCalledTimes(2)
    expect(setter).not.toHaveBeenCalled()
    expect(isFillFocus(field)).toBe(false)
  })

  it('treats a focus change from an input handler as a new selection', async () => {
    const { detach, roots, button, password } = loginForm(() => {
      setValue(password, 'example', () => {})
      return { state: 'filled', matchKind: 'exact' }
    })
    try {
      const username = document.querySelector('input')!
      password.addEventListener('input', () => username.focus())
      await vi.waitFor(() => expect(button.disabled).toBe(false))
      trustedClick(button)
      await vi.waitFor(() => expect(document.activeElement).toBe(username))
      expect(statusText(roots)).toBe('')
      expect(isFillFocus(password)).toBe(false)
    } finally {
      detach()
    }
  })

  it('ignores a late login confirmation after focus moves to another field', async () => {
    let finish!: (value: unknown) => void
    const request = vi.fn(() => new Promise((resolve) => { finish = resolve }))
    const { detach, roots, password, button } = loginForm(request)
    try {
      await vi.waitFor(() => expect(button.disabled).toBe(false))
      trustedClick(button)
      await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
      password.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      finish({ state: 'filled', matchKind: 'exact' })
      await vi.waitFor(() => expect(button.disabled).toBe(false))
      expect(statusText(roots)).toBe('')
      expect(button.hidden).toBe(false)
    } finally {
      detach()
    }
  })

  it('reports no overlay before one is attached', () => {
    expect(showFillStatus({ code: 'cancelled' })).toBe(false)
  })

  it('shows the same text the overlay button would', () => {
    const roots = captureShadow()
    document.body.innerHTML = '<input type="text" autocomplete="username" /><input type="password" name="password" />'
    giveInputsLayout()
    const detach = attachInlineButton(baseOptions())
    document.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))

    expect(showFillStatus({ state: 'unavailable', code: 'cancelled' })).toBe(true)
    expect(statusText(roots)).toBe('Fill cancelled.')
    detach()
  })

  it('reports the status as unseen when the overlay was dismissed', () => {
    document.body.innerHTML = '<input type="text" autocomplete="username" /><input type="password" name="password" />'
    giveInputsLayout()
    const detach = attachInlineButton(baseOptions())
    document.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(promptShown(overlayHost())).toBe(false)
    expect(showFillStatus({ state: 'unavailable', code: 'cancelled' })).toBe(false)
    detach()
  })

  it('keeps the toolbar fallback if the page removes the host', () => {
    const { detach } = loginForm()
    try {
      const host = overlayHost()!
      host.remove()
      const replacement = document.createElement('div')
      replacement.id = host.id
      replacement.popover = 'manual'
      document.documentElement.append(replacement)
      replacement.showPopover()
      expect(showFillStatus({ state: 'unavailable', code: 'lookalike-domain' })).toBe(false)
    } finally {
      detach()
    }
  })

  it('reports no overlay after it is detached', () => {
    document.body.innerHTML = '<input type="text" autocomplete="username" /><input type="password" name="password" />'
    giveInputsLayout()
    const detach = attachInlineButton(baseOptions())
    document.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    detach()

    expect(showFillStatus({ state: 'unavailable', code: 'cancelled' })).toBe(false)
  })
})
