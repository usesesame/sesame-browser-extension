// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachInlineButton, overlayHost } from '../../src/content/overlay'
import { stubVisibilityObserver, trustedClick, trustedPress, visibilityObserver } from './release-visibility-stub'
import { captureShadow, promptShown } from './overlay-fixtures'

function giveInputsLayout() {
  for (const input of document.querySelectorAll('input')) {
    input.setAttribute('style', 'opacity:1;display:block;visibility:visible')
    input.getBoundingClientRect = () => ({
      width: 180, height: 32, top: 10, left: 10, bottom: 42, right: 190, x: 10, y: 10, toJSON: () => ({}),
    }) as DOMRect
  }
}

function giveHostCenterLayout(): HTMLElement {
  const host = overlayHost()
  if (!host) throw new Error('no overlay host')
  host.getBoundingClientRect = () => ({
    width: 120, height: 30, top: 200, left: 100, bottom: 230, right: 220, x: 100, y: 200, toJSON: () => ({}),
  }) as DOMRect
  return host
}

function focusFirstInput() {
  document.querySelector('input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
}

function buttonIn(roots: ShadowRoot[], label: string): HTMLButtonElement {
  return roots.flatMap((root) => [...root.querySelectorAll('button')])
    .find((button) => button.textContent === label) as HTMLButtonElement
}

function styleText(roots: ShadowRoot[]): string {
  return roots.flatMap((root) => [...root.querySelectorAll('style')])
    .map((style) => style.textContent ?? '')
    .join('')
}

function statusText(roots: ShadowRoot[]): string {
  return roots.flatMap((root) => [...root.querySelectorAll('.status')])
    .map((node) => node.textContent ?? '')
    .join('')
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

function openLogin() {
  const roots = captureShadow()
  document.body.innerHTML = '<input type="text" autocomplete="username" /><input type="password" />'
  giveInputsLayout()
  const onFillRequest = vi.fn().mockResolvedValue({ state: 'filled', matchKind: 'exact' })
  const detach = attachInlineButton({ ...baseOptions(), onFillRequest })
  focusFirstInput()
  return { roots, onFillRequest, detach }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  vi.useRealTimers()
})

async function settle(ms = 150) {
  await vi.advanceTimersByTimeAsync(ms)
}

async function expectArmed(button: HTMLButtonElement) {
  await settle(100)
  expect(button.disabled).toBe(false)
}

describe('the inline release gate', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    overlayHost()?.remove()
    document.body.innerHTML = ''
    stubVisibilityObserver()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('tracks v2 visibility with a delay of at least 100 ms', () => {
    const { detach } = openLogin()
    const observer = visibilityObserver()
    expect(observer.options?.trackVisibility).toBe(true)
    expect(observer.options?.delay ?? 0).toBeGreaterThanOrEqual(100)
    expect(observer.options?.threshold).toEqual([0, 0.95])
    const card = observer.observed[0]
    expect(card.className).toBe('card')
    expect((card.getRootNode() as ShadowRoot).host).toBe(overlayHost())
    detach()
  })

  it('keeps the closed shadow host opaque with the token styles', () => {
    const { roots, detach } = openLogin()
    const css = styleText(roots)
    expect(css).toMatch(/:host\s*\{[^}]*all:\s*initial/)
    expect(css).toMatch(/:host\s*\{[^}]*opacity:\s*1\s*!important/)
    detach()
  })

  it('does not arm the release control while the overlay is not visible', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    expect(button.disabled).toBe(true)
    visibilityObserver().report({ isVisible: false, isIntersecting: true })
    await settle()
    expect(button.disabled).toBe(true)
    button.click()
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()
    detach()
  })

  it('drops an unconfirmed reading when the overlay stops being visible', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    visibilityObserver().report({ isVisible: false, isIntersecting: true })
    await settle()
    expect(button.disabled).toBe(true)
    button.click()
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()
    detach()
  })

  it('arms only after visibility holds, then releases one request', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await settle(99)
    expect(button.disabled).toBe(true)
    await settle(1)
    expect(button.disabled).toBe(false)
    trustedClick(button)
    await settle(0)
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })

  it('refuses release while a competing top layer element is open', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    const popover = document.createElement('div')
    popover.popover = 'manual'
    document.body.append(popover)
    popover.showPopover()
    popover.dispatchEvent(new Event('toggle'))

    await settle(0)
    expect(button.disabled).toBe(true)
    button.click()
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()

    popover.remove()
    document.body.dispatchEvent(new Event('toggle'))
    await expectArmed(button)
    trustedClick(button)
    await settle(0)
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })

  it('fails closed when track visibility is unavailable', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const roots = captureShadow()
    document.body.innerHTML = '<input type="text" autocomplete="username" /><input type="password" />'
    giveInputsLayout()
    const onFillRequest = vi.fn()
    const detach = attachInlineButton({ ...baseOptions(), onFillRequest })
    focusFirstInput()
    const button = buttonIn(roots, 'Fill with Sesame')
    expect(button.disabled).toBe(true)
    button.click()
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('Use the Sesame popup to fill.')
    detach()
  })

  it('fails closed when the observer omits the visibility field', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isIntersecting: true })
    await settle(0)
    expect(button.disabled).toBe(true)
    expect(statusText(roots)).toContain('Use the Sesame popup to fill.')
    button.click()
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()
    detach()
  })

  it('refuses release when the host turns transparent after confirmation', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    overlayHost()!.style.setProperty('opacity', '0', 'important')
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    expect(button.disabled).toBe(true)
    detach()
  })

  it('refuses an untrusted click while the gate is open', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    button.click()
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    detach()
  })

  it('refuses release when the pointer hit test lands on another element', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    const decoy = document.createElement('div')
    document.body.append(decoy)
    const hitTest = vi.spyOn(document, 'elementFromPoint').mockReturnValue(decoy)
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    hitTest.mockRestore()
    detach()
  })

  it('refuses a trusted click when a pointer-transparent cover is added', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    observer.reading = { isVisible: false, isIntersecting: true }
    const cover = document.createElement('div')
    cover.style.cssText = 'position:fixed;inset:0;pointer-events:none'
    document.body.append(cover)
    await settle(0)
    expect(button.disabled).toBe(true)

    trustedClick(button)
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()

    observer.reading = { isVisible: true, isIntersecting: true }
    cover.remove()
    await expectArmed(button)
    trustedClick(button)
    await settle(0)
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })

  it('refuses a trusted click when an existing cover is restyled or reclassed', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    const cover = document.createElement('div')
    cover.style.cssText = 'position:fixed;inset:0;pointer-events:none'
    document.body.append(cover)
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    observer.reading = { isVisible: false, isIntersecting: true }
    cover.setAttribute('class', 'covering')
    await settle(0)
    expect(button.disabled).toBe(true)
    trustedClick(button)
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()

    observer.reading = { isVisible: true, isIntersecting: true }
    cover.removeAttribute('class')
    await expectArmed(button)

    observer.reading = { isVisible: false, isIntersecting: true }
    cover.style.opacity = '1'
    await settle(0)
    expect(button.disabled).toBe(true)
    trustedClick(button)
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()
    detach()
  })

  it('applies a queued hidden reading at click time', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    trustedPress(button)
    observer.queue({ isVisible: false, isIntersecting: true })
    trustedClick(button, {}, false)
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    detach()
  })

  it('keeps the gate open when only the host moves', async () => {
    const { roots, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    overlayHost()!.style.top = '40px'
    await settle(0)
    expect(button.disabled).toBe(false)
    detach()
  })

  it('releases a trusted keyboard click at the host center', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    const host = giveHostCenterLayout()
    const hitPoints: Array<{ x: number; y: number }> = []
    const hitTest = vi.spyOn(document, 'elementFromPoint').mockImplementation((x, y) => {
      hitPoints.push({ x, y })
      return host
    })
    trustedClick(button, { detail: 0, clientX: 0, clientY: 0 })

    await settle(0)
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    expect(hitPoints).toEqual([{ x: 160, y: 215 }])
    hitTest.mockRestore()
    detach()
  })

  it('refuses a trusted keyboard click when a decoy covers the host center', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    const host = giveHostCenterLayout()
    const decoy = document.createElement('div')
    document.body.append(decoy)
    const hitTest = vi.spyOn(document, 'elementFromPoint').mockImplementation((x, y) =>
      x === 160 && y === 215 ? decoy : host,
    )
    trustedClick(button, { detail: 0, clientX: 0, clientY: 0 })
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    hitTest.mockRestore()
    detach()
  })

  it('re-arms from a forced reading after a failed click check', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    observer.reading = { isVisible: false, isIntersecting: true }
    overlayHost()!.style.setProperty('opacity', '0', 'important')
    trustedClick(button)
    expect(button.disabled).toBe(true)
    expect(onFillRequest).not.toHaveBeenCalled()

    observer.reading = { isVisible: true, isIntersecting: true }
    overlayHost()!.style.removeProperty('opacity')
    await expectArmed(button)

    trustedClick(button)
    await settle(0)
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })

  it('applies the same check to create password', async () => {
    const roots = captureShadow()
    document.body.innerHTML =
      '<input type="password" name="new_password" /><input type="password" name="confirm_password" />'
    giveInputsLayout()
    const onCreatePasswordRequest = vi.fn().mockResolvedValue({ ok: true })
    const detach = attachInlineButton({ ...baseOptions(), onCreatePasswordRequest })
    focusFirstInput()
    const create = buttonIn(roots, 'Create password with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(create)

    overlayHost()!.style.setProperty('opacity', '0', 'important')
    trustedClick(create)
    await settle(0)

    expect(onCreatePasswordRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    expect(buttonIn(roots, 'Copy password')).toBeUndefined()
    detach()
  })

  it('re-arms only after a fresh reading once the overlay was hidden and shown', async () => {
    const roots = captureShadow()
    document.body.innerHTML =
      '<input type="text" autocomplete="username" /><input type="password" />'
    giveInputsLayout()
    const onFillRequest = vi.fn().mockResolvedValue({ state: 'filled', matchKind: 'exact' })
    const detach = attachInlineButton({ ...baseOptions(), onFillRequest })
    focusFirstInput()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    const dismiss = roots.flatMap((root) => [...root.querySelectorAll('button')])
      .find((candidate) => candidate.title === 'Dismiss') as HTMLButtonElement
    dismiss.click()
    visibilityObserver().report({ isVisible: false, isIntersecting: false })
    await settle(0)
    document.querySelectorAll('input')[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await settle(0)
    expect(promptShown(overlayHost())).toBe(true)
    await settle(150)

    expect(button.disabled).toBe(true)
    trustedClick(button)
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()

    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)
    trustedClick(button)
    await settle(0)
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })
  it('stays disabled while the painted prompt is under half the size scripts see', async () => {
    const { roots, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true, height: 21 })
    await settle()
    expect(button.disabled).toBe(true)
    visibilityObserver().report({ isVisible: true, isIntersecting: true, height: 22 })
    await expectArmed(button)
    detach()
  })

  it('keeps reading the painted size while the prompt is open', async () => {
    const { roots, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    observer.reading = { isVisible: true, isIntersecting: true, height: 19 }
    await settle(150)
    expect(button.disabled).toBe(true)
    detach()
  })

  it('refuses a click whose press began before the prompt was confirmed', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: false, isIntersecting: true })
    trustedPress(button)
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    trustedClick(button, {}, false)
    await settle(0)
    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    detach()
  })

  it('takes a fresh reading after the click before it releases', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    const unobservedBefore = observer.unobserved.length
    trustedClick(button)
    expect(onFillRequest).not.toHaveBeenCalled()
    expect(observer.unobserved.length).toBe(unobservedBefore + 1)
    await settle(0)
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })

  it('refuses release when a stylesheet cover appears before the next periodic reading', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    observer.reading = { isVisible: false, isIntersecting: true }
    trustedClick(button)
    await settle()
    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    expect(button.disabled).toBe(true)
    detach()
  })

  it('ignores a second click while the fresh reading is pending', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    trustedClick(button)
    trustedClick(button)
    await settle()
    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })

  it('refuses release when no fresh reading arrives', async () => {
    const { roots, onFillRequest, detach } = openLogin()
    const button = buttonIn(roots, 'Fill with Sesame')
    const observer = visibilityObserver()
    observer.report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)

    observer.observe = () => {}
    trustedClick(button)
    await settle(1100)
    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    detach()
  })
})

describe('the inline release gate against page styling techniques', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    overlayHost()?.remove()
    document.documentElement.removeAttribute('style')
    document.body.innerHTML = ''
    stubVisibilityObserver()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.documentElement.removeAttribute('style')
  })

  async function armedLogin() {
    const opened = openLogin()
    const button = buttonIn(opened.roots, 'Fill with Sesame')
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)
    return { ...opened, button }
  }

  const stylingAttacks: Array<[string, (host: HTMLElement) => void]> = [
    ['hides the control host with visibility', (host) => host.style.setProperty('visibility', 'hidden', 'important')],
    ['masks the control host with mask-image', (host) =>
      host.style.setProperty('mask-image', 'linear-gradient(transparent, transparent)')],
  ]

  const displacements: Array<[string, (host: HTMLElement) => void]> = [
    ['takes the control host out of the top layer', (host) => host.hidePopover()],
    ['moves the control host under another element', (host) => {
      const wrapper = document.createElement('div')
      document.body.append(wrapper)
      wrapper.append(host)
    }],
  ]

  it.each(stylingAttacks)('refuses a trusted click after page script %s and the gate re-arms', async (_name, attack) => {
    const { roots, onFillRequest, button, detach } = await armedLogin()

    attack(overlayHost()!)
    await settle(300)
    await expectArmed(button)
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    detach()
  })

  it.each(displacements)('puts itself back on top after page script %s', async (_name, displace) => {
    const { onFillRequest, button, detach } = await armedLogin()
    const host = overlayHost()!

    displace(host)
    await vi.waitFor(() => expect(host.parentNode === document.documentElement && promptShown(host)).toBe(true))
    visibilityObserver().report({ isVisible: true, isIntersecting: true })
    await expectArmed(button)
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).toHaveBeenCalledTimes(1)
    detach()
  })

  it.each([...stylingAttacks, ...displacements])('disarms the control as soon as page script %s', async (_name, attack) => {
    const { onFillRequest, button, detach } = await armedLogin()

    attack(overlayHost()!)
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    detach()
  })

  it('mounts the control in the top layer so styles on the page around it cannot reach it', () => {
    const { detach } = openLogin()
    expect(overlayHost()!.parentElement).toBe(document.documentElement)
    expect(overlayHost()!.popover).toBe('manual')
    expect(promptShown(overlayHost())).toBe(true)
    detach()
  })

  it.each(['popover', 'dialog'])('stays away from a field inside an open %s of the page', async (kind) => {
    captureShadow()
    const layer = document.createElement(kind === 'dialog' ? 'dialog' : 'div')
    layer.innerHTML = '<input type="text" autocomplete="username" /><input type="password" />'
    if (kind === 'popover') layer.popover = 'manual'
    else layer.setAttribute('open', '')
    document.body.append(layer)
    if (kind === 'popover') layer.showPopover()
    else modalAfterArming(layer)()
    giveInputsLayout()
    const detach = attachInlineButton(baseOptions())
    focusFirstInput()
    expect(promptShown(overlayHost())).toBe(false)
    detach()
  })

  function modalAfterArming(dialog: Element) {
    const originalMatches = Element.prototype.matches
    let layerOpen = false
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':modal' ? layerOpen && this === dialog : originalMatches.call(this, selector)
    })
    return () => { layerOpen = true }
  }

  it('refuses a trusted click when a popover opens before its toggle event arrives', async () => {
    const popover = document.createElement('div')
    popover.popover = 'manual'
    const { roots, onFillRequest, button, detach } = await armedLogin()
    document.body.append(popover)
    await settle(150)
    await expectArmed(button)

    popover.showPopover()
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    detach()
  })

  it('refuses a trusted click when a popover inside an open page shadow root opens', async () => {
    const holder = document.createElement('div')
    const popover = document.createElement('div')
    popover.popover = 'manual'
    holder.attachShadow({ mode: 'open' }).append(popover)
    const { roots, onFillRequest, button, detach } = await armedLogin()
    document.body.append(holder)
    await settle(150)
    await expectArmed(button)

    popover.showPopover()
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    detach()
  })

  it('refuses a trusted click when a modal dialog opens after confirmation', async () => {
    const dialog = document.createElement('dialog')
    dialog.setAttribute('open', '')
    const open = modalAfterArming(dialog)
    const { roots, onFillRequest, button, detach } = await armedLogin()
    document.body.append(dialog)
    await settle(150)
    await expectArmed(button)

    open()
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    expect(statusText(roots)).toContain('cannot confirm this control is visible')
    detach()
  })

  it('disarms the control when page script moves focus to another field', async () => {
    const { onFillRequest, button, detach } = await armedLogin()

    document.querySelectorAll('input')[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(button.disabled).toBe(true)
    trustedClick(button)
    await settle(0)

    expect(onFillRequest).not.toHaveBeenCalled()
    detach()
  })
})
