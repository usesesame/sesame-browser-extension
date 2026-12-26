import { isVisibleElement, rootElements } from '../shared/dom'

type Box = Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom'>
type Position = { left: number; top: number }

const GAP = 5
const MARGIN = 8
const MAX_DISTANCE = 112
const OBSTACLES = [
  'input', 'textarea', 'select', 'button', 'label', 'a[href]', '[contenteditable="true"]',
  '[role="button"]', '[role="link"]', '[role="alert"]', '[role="heading"]',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'legend',
].join(',')

function visibleControl(element: Element): boolean {
  if (element.checkVisibility) return element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  return !(element instanceof HTMLElement) || isVisibleElement(element)
}

function nearbyControls(field: HTMLInputElement, area: Box): Box[] {
  const controls: Box[] = []
  let root = field.getRootNode()
  while (root instanceof ShadowRoot || root instanceof Document) {
    for (const element of rootElements(root, OBSTACLES)) {
      if (element === field) continue
      for (const rect of element.getClientRects()) {
        if (!rect.width || !rect.height || rect.right <= area.left || rect.left >= area.right
          || rect.bottom <= area.top || rect.top >= area.bottom) continue
        if (!visibleControl(element)) break
        controls.push(rect)
      }
    }
    if (!(root instanceof ShadowRoot)) break
    root = root.host.getRootNode()
  }
  return controls
}

export function overlayPlacement(
  field: HTMLInputElement,
  host: HTMLElement,
  previous?: { center: number; above: boolean },
): Position | undefined {
  const bounds = field.getBoundingClientRect()
  const viewport = window.visualViewport
  const x = viewport?.offsetLeft ?? 0
  const y = viewport?.offsetTop ?? 0
  const right = x + (viewport?.width ?? window.innerWidth)
  const bottom = y + (viewport?.height ?? window.innerHeight)
  if (bounds.right <= x || bounds.bottom <= y || bounds.left >= right || bounds.top >= bottom) return

  const { width, height } = host.getBoundingClientRect()
  const minLeft = x + MARGIN
  const maxLeft = right - width - MARGIN
  const minTop = y + MARGIN
  const maxTop = bottom - height - MARGIN
  if (minLeft > maxLeft || minTop > maxTop) return
  const clampLeft = (value: number) => Math.max(minLeft, Math.min(value, maxLeft))
  const left = clampLeft(bounds.left + (previous?.center ?? width / 2) - width / 2)
  const below = bounds.bottom + GAP
  const above = bounds.top - GAP - height
  const middle = Math.max(minTop, Math.min((bounds.top + bounds.bottom - height) / 2, maxTop))
  const controls = nearbyControls(field, {
    left: Math.min(left, bounds.left - GAP - width),
    right: Math.max(left + width, bounds.right + GAP + width),
    top: above - MAX_DISTANCE,
    bottom: below + MAX_DISTANCE + height,
  })
  const clear = (point: Position) => point.left >= minLeft && point.left <= maxLeft
    && point.top >= minTop && point.top <= maxTop
    && !controls.some(rect => rect.right > point.left && rect.left < point.left + width
      && rect.bottom > point.top && rect.top < point.top + height)
  const vertical = previous?.above ? [above, below] : [below, above]
  const candidates = [
    ...vertical.map(top => ({ left, top })),
    { left: bounds.right + GAP, top: middle },
    { left: bounds.left - GAP - width, top: middle },
    ...vertical.map(top => ({ left: clampLeft(bounds.right - width), top })),
  ]
  const adjacent = candidates.find(clear)
  if (adjacent) return adjacent

  const column = controls.filter(rect => rect.right > left && rect.left < left + width)
    .sort((a, b) => a.top - b.top)
  let after = below
  for (const rect of column) {
    if (rect.top >= after + height) break
    if (rect.bottom > after) after = rect.bottom + GAP
  }
  let before = above
  for (const rect of column.reverse()) {
    if (rect.top < before + height && rect.bottom > before) before = rect.top - GAP - height
  }
  const preferAbove = above - before < after - below
  const slots = preferAbove ? [before, after] : [after, before]
  const top = slots.find(y => y >= minTop && y <= maxTop && y >= above - MAX_DISTANCE && y <= below + MAX_DISTANCE)
  return top === undefined ? undefined : { left, top }
}
