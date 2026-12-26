export interface VisibleInputOptions {
  excludePassword?: boolean
  rejectAriaHiddenAncestor?: boolean
  minimumSize?: number
}

export function isVisibleInput(input: HTMLInputElement, options: VisibleInputOptions = {}): boolean {
  if (input.disabled || input.readOnly || input.type === 'hidden' || input.matches(':disabled')) return false
  if (options.excludePassword && input.type === 'password') return false
  return isVisibleElement(input, options.minimumSize ?? 1)
}

export function isVisibleElement(element: HTMLElement, minimumSize = 0): boolean {
  if (!element.isConnected || element.ownerDocument !== document) return false
  if (element.checkVisibility && !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
  const bounds = element.getBoundingClientRect()
  if (!(bounds.width > minimumSize && bounds.height > minimumSize)) return false
  let fixed = false
  let current: Element | null = element
  for (let depth = 0; current; depth++) {
    if (depth > 256 || Element.prototype.matches.call(current, '[hidden], [inert], [aria-hidden="true" i]')) return false
    const style = getComputedStyle(current)
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse'
      || style.contentVisibility === 'hidden' || Number.parseFloat(style.opacity) === 0
      || /opacity\(0(?:%|\.0+)?\)/.test(style.filter)
      || fullyClipped(style)) return false
    if (style.position === 'fixed') fixed = true
    if (current !== element && clippedByParent(current, style, bounds)) return false
    current = composedParent(current)
  }
  if (bounds.right + (fixed ? 0 : window.scrollX) <= 0 || bounds.bottom + (fixed ? 0 : window.scrollY) <= 0) return false
  if (bounds.right <= 0 || bounds.bottom <= 0 || bounds.left >= window.innerWidth || bounds.top >= window.innerHeight) return !fixed
  if (!document.documentElement.clientWidth || !document.documentElement.clientHeight) return true
  const left = Math.max(bounds.left, 0)
  const right = Math.min(bounds.right, window.innerWidth)
  const top = Math.max(bounds.top, 0)
  const bottom = Math.min(bounds.bottom, window.innerHeight)
  return [0.5, 0.15, 0.85].some((fraction) => {
    const x = left + fraction * (right - left)
    const y = top + fraction * (bottom - top)
    let hit = document.elementFromPoint(x, y)
    for (let depth = 0; hit && depth <= 8; depth++) {
      if (hit === element || element.contains(hit)) return true
      const root = hit.shadowRoot
      if (!(root instanceof ShadowRoot) || !root.elementFromPoint) return false
      hit = root.elementFromPoint(x, y)
    }
    return false
  })
}

function composedParent(element: Element): Element | null {
  const parent = element.assignedSlot ?? element.parentNode
  return parent instanceof ShadowRoot ? parent.host : parent instanceof Element ? parent : null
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

function clippedByParent(parent: Element, style: CSSStyleDeclaration, bounds: DOMRect): boolean {
  const x = /^(hidden|clip)$/.test(style.overflowX || style.overflow)
  const y = /^(hidden|clip)$/.test(style.overflowY || style.overflow)
  if (!x && !y) return false
  const box = Element.prototype.getBoundingClientRect.call(parent)
  return (x && (box.width === 0 || bounds.right <= box.left || bounds.left >= box.right))
    || (y && (box.height === 0 || bounds.bottom <= box.top || bounds.top >= box.bottom))
}
