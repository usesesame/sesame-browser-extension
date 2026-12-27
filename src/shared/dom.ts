type DocumentProperty = 'documentElement' | 'activeElement' | 'fullscreenElement' | 'visibilityState' | 'readyState'

export function documentProperty<Key extends DocumentProperty>(key: Key): Document[Key] {
  return Reflect.get(Document.prototype, key, document) as Document[Key]
}

type DocumentMethod = 'elementFromPoint' | 'createTreeWalker' | 'getElementById' | 'querySelectorAll'
  | 'createElement' | 'createElementNS' | 'addEventListener' | 'removeEventListener'

export function documentMethod<Key extends DocumentMethod>(key: Key, owner = document): Document[Key] {
  const value = owner[key]
  const method = typeof value === 'function' ? value : Document.prototype[key]
  return method.bind(owner) as Document[Key]
}

export function rootElements(root: Document | ShadowRoot, selector: string) {
  return root instanceof Document ? documentMethod('querySelectorAll', root)(selector) : root.querySelectorAll(selector)
}

export const MAX_SHADOW_DEPTH = 8

export function focusedElement() {
  let active = documentProperty('activeElement')
  for (let depth = 0; active && depth < MAX_SHADOW_DEPTH; depth++) {
    const inner = active.shadowRoot?.activeElement
    if (!inner) break
    active = inner
  }
  return active
}

function containsFocus(ancestor: Element) {
  const focus = focusedElement()
  if (!focus || !Element.prototype.matches.call(focus, ':focus')) return false
  let node: Node | null = focus
  for (let depth = 0; node && depth <= 256; depth++) {
    if (node === ancestor) return true
    node = composedParentNode(node)
  }
  return false
}

export interface VisibleInputOptions {
  excludePassword?: boolean
  rejectAriaHiddenAncestor?: boolean
  minimumSize?: number
}

type Visibility = 'visible' | 'hidden' | 'covered'

export function isVisibleInput(input: HTMLInputElement, options: VisibleInputOptions = {}): boolean {
  return inputVisibility(input, options) === 'visible'
}

export function inputVisibility(input: HTMLInputElement, options: VisibleInputOptions = {}): Visibility {
  if (input.disabled || input.readOnly || input.type === 'hidden' || input.matches(':disabled')) return 'hidden'
  if (options.excludePassword && input.type === 'password') return 'hidden'
  return elementVisibility(input, options.minimumSize ?? 1)
}

export function isVisibleElement(element: HTMLElement, minimumSize = 0): boolean {
  return elementVisibility(element, minimumSize) === 'visible'
}

function elementVisibility(element: HTMLElement, minimumSize: number): Visibility {
  if (!element.isConnected || element.ownerDocument !== document) return 'hidden'
  if (element.checkVisibility && !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return 'hidden'
  let bounds = element.getBoundingClientRect()
  if (!(bounds.width > minimumSize && bounds.height > minimumSize)) return 'hidden'
  let fixed = false
  let target: Element = element
  let current: Element | null = element
  for (let depth = 0; current; depth++) {
    if (depth > 256 || Element.prototype.hasAttribute.call(current, 'inert')) return 'hidden'
    if (Element.prototype.getAttribute.call(current, 'aria-hidden')?.toLowerCase() === 'true'
      && (current === element || !containsFocus(current))) return 'hidden'
    const style = getComputedStyle(current)
    if (current === element && (style.visibility === 'hidden' || style.visibility === 'collapse')) return 'hidden'
    if (style.display === 'none' || style.contentVisibility === 'hidden' || Number.parseFloat(style.opacity) === 0
      || /opacity\(0(?:%|\.0+)?\)/.test(style.filter)
      || fullyClipped(style)) return 'hidden'
    if (style.position === 'fixed') fixed = true
    if (current !== element) {
      const reachable = reachableBounds(current, style, bounds)
      if (!reachable) return 'hidden'
      if (reachable !== bounds) target = current
      bounds = reachable
    }
    const parent = composedParentNode(current)
    current = parent instanceof ShadowRoot ? parent.host : parent instanceof Element ? parent : null
  }
  if (bounds.right + (fixed ? 0 : window.scrollX) <= 0 || bounds.bottom + (fixed ? 0 : window.scrollY) <= 0) return 'hidden'
  if (bounds.right <= 0 || bounds.bottom <= 0 || bounds.left >= window.innerWidth || bounds.top >= window.innerHeight) {
    return fixed ? 'hidden' : 'visible'
  }
  const root = documentProperty('documentElement')
  if (!root.clientWidth || !root.clientHeight) return 'visible'
  return hitTarget(target, bounds) ? 'visible' : 'covered'
}

function hitTarget(element: Element, bounds: DOMRect) {
  const left = Math.max(bounds.left, 0)
  const right = Math.min(bounds.right, window.innerWidth)
  const top = Math.max(bounds.top, 0)
  const bottom = Math.min(bounds.bottom, window.innerHeight)
  const elementFromPoint = documentMethod('elementFromPoint')
  return [0.5, 0.15, 0.85].some((fraction) => {
    const x = left + fraction * (right - left)
    const y = top + fraction * (bottom - top)
    let hit = elementFromPoint(x, y)
    for (let depth = 0; hit && depth <= MAX_SHADOW_DEPTH; depth++) {
      if (hit === element || Node.prototype.contains.call(element, hit)) return true
      const label = Element.prototype.closest.call(hit, 'label')
      if (label instanceof HTMLLabelElement && label.control === element) return true
      const root = hit.shadowRoot
      if (!(root instanceof ShadowRoot) || !root.elementFromPoint) return false
      hit = root.elementFromPoint(x, y)
    }
    return false
  })
}

export function composedParentNode(node: Node): Node | null {
  if (node instanceof ShadowRoot) return node.host
  if (!(node instanceof HTMLFormElement)) return (node instanceof Element && node.assignedSlot) || node.parentNode
  const slot = Object.getOwnPropertyDescriptor(Element.prototype, 'assignedSlot')?.get
  const parent = Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode')?.get
  return slot?.call(node) ?? parent?.call(node) ?? null
}

function fullyClipped(style: CSSStyleDeclaration): boolean {
  const rect = style.clip?.match(/^rect\(([^)]+)\)/)
  if (rect) {
    const [top, right, bottom, left] = rect[1].split(/[,\s]+/).map(Number.parseFloat)
    if (right <= left || bottom <= top) return true
  }
  const path = style.clipPath
  if (!path || path === 'none') return false
  if (/^(?:circle|ellipse)\(0(?:px|%)?(?:\s|\))/.test(path)) return true
  const inset = path.match(/^inset\(([^)]+)\)/)
  if (!inset) return false
  const [top, right = top, bottom = top, left = right] = inset[1].split(/\s+/)
    .map((part) => part.endsWith('%') ? Number.parseFloat(part) : 0)
  return top + bottom >= 100 || left + right >= 100
}

function scrollMetric(element: Element, key: 'scrollLeft' | 'scrollTop' | 'scrollHeight' | 'scrollWidth'): number {
  if (!(element instanceof HTMLFormElement)) return element[key]
  return Object.getOwnPropertyDescriptor(Element.prototype, key)?.get?.call(element) ?? 0
}

function reachableBounds(parent: Element, style: CSSStyleDeclaration, bounds: DOMRect): DOMRect | null {
  const x = style.overflowX || style.overflow
  const y = style.overflowY || style.overflow
  const clips = /^(hidden|clip|auto|scroll)$/
  if (!clips.test(x) && !clips.test(y)) return bounds
  const box = Element.prototype.getBoundingClientRect.call(parent)
  if ((clips.test(x) && box.width === 0) || (clips.test(y) && box.height === 0)) return null
  const outsideX = clips.test(x) && (bounds.right <= box.left || bounds.left >= box.right)
  const outsideY = clips.test(y) && (bounds.bottom <= box.top || bounds.top >= box.bottom)
  if (!outsideX && !outsideY) return bounds
  if (outsideX) {
    const left = box.left - scrollMetric(parent, 'scrollLeft')
    if (x === 'hidden' || x === 'clip' || bounds.right <= left || bounds.left >= left + scrollMetric(parent, 'scrollWidth')) return null
  }
  if (outsideY) {
    const top = box.top - scrollMetric(parent, 'scrollTop')
    if (y === 'hidden' || y === 'clip' || bounds.bottom <= top || bounds.top >= top + scrollMetric(parent, 'scrollHeight')) return null
  }
  return box
}
