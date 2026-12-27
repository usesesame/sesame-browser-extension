import { vi } from 'vitest'

const openPopovers = new WeakSet<Element>()
const matches = Element.prototype.matches

Element.prototype.matches = function (this: Element, selector: string) {
  return selector === ':popover-open' ? this.isConnected && openPopovers.has(this) : matches.call(this, selector)
} as typeof matches
HTMLElement.prototype.showPopover = function () {
  if (!this.isConnected || !this.popover) throw new DOMException('Not a connected popover', 'InvalidStateError')
  openPopovers.add(this)
}
HTMLElement.prototype.hidePopover = function () {
  openPopovers.delete(this)
}

export function promptShown(host: HTMLElement | null): boolean {
  return host?.matches(':popover-open') ?? false
}

export function giveInputsLayout() {
  for (const input of document.querySelectorAll('input, button')) {
    input.setAttribute('style', 'opacity:1;display:block;visibility:visible')
    input.getBoundingClientRect = () => ({ width: 180, height: 32, top: 10, left: 10, bottom: 42, right: 190, x: 10, y: 10, toJSON: () => ({}) }) as DOMRect
  }
}

export function captureShadow(): ShadowRoot[] {
  const roots: ShadowRoot[] = []
  const original = Element.prototype.attachShadow
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
    const root = original.call(this, { ...init, mode: 'open' })
    roots.push(root)
    return root
  })
  return roots
}
