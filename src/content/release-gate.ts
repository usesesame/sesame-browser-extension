import { composedParentNode, documentMethod, documentProperty, rootElements } from '../shared/dom'

declare global {
  interface IntersectionObserverInit {
    trackVisibility?: boolean
    delay?: number
  }
  interface IntersectionObserverEntry {
    readonly isVisible?: boolean
  }
}

const OBSERVER_DELAY_MS = 100
const VISIBLE_HOLD_MS = 100
const VISIBILITY_ATTRIBUTES = ['class', 'style', 'hidden', 'open', 'popover']
const FRESH_READING_TIMEOUT_MS = 1000
const NEXT_READING_MS = 150
const SMALLEST_READABLE_ZOOM = 0.5
const SMALLEST_SHOWN_SHARE = 0.95
const HIDING_PROPERTIES = [
  'filter',
  'transform',
  'clip-path',
  'mask-image',
  '-webkit-mask-image',
  '-webkit-mask-box-image-source',
]

export const RELEASE_BLOCKED_MESSAGE =
  'Sesame cannot confirm this control is visible. Close anything covering the page and try again.'

export const RELEASE_UNSUPPORTED_MESSAGE =
  'This browser cannot verify the control is visible. Use the Sesame popup to fill.'

export interface ReleaseGate {
  readonly supported: boolean
  observe(host: Element, shown: Element): void
  rearm(): void
  isOpen(): boolean
  press(event: Event): void
  allowsClick(event: MouseEvent): boolean
  confirmFresh(): Promise<boolean>
  invalidate(): void
  destroy(): void
}

function styleUnsafeForRelease(style: CSSStyleDeclaration): boolean {
  if (style.visibility !== '' && style.visibility !== 'visible') return true
  if (style.opacity !== '') {
    const opacity = Number.parseFloat(style.opacity)
    if (Number.isNaN(opacity) || opacity <= 0) return true
  }
  return HIDING_PROPERTIES.some((property) => {
    const value = style.getPropertyValue(property)
    return value !== '' && value !== 'none'
  })
}

function ownStylesApply(card: Element): boolean {
  const root = card.getRootNode()
  if (!(root instanceof ShadowRoot)) return false
  return Array.from(root.querySelectorAll('style')).every((style) => style.sheet !== null)
}

export function promptAttached(host: Element, card: Element): boolean {
  return host.parentNode === documentProperty('documentElement') && ownStylesApply(card)
}

export function promptOnTop(host: Element, card: Element): boolean {
  return promptAttached(host, card) && selectorState(host, ':popover-open') === 'yes'
}

function promptUnsafeForRelease(host: Element, card: Element): boolean {
  if (!promptOnTop(host, card)) return true
  if (host.currentCSSZoom < SMALLEST_READABLE_ZOOM) return true
  return styleUnsafeForRelease(getComputedStyle(host))
}

function paintedReadably(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting || entry.intersectionRatio < SMALLEST_SHOWN_SHARE) return false
  const natural = entry.target instanceof HTMLElement ? entry.target.offsetHeight : 0
  return entry.boundingClientRect.height >= natural * SMALLEST_READABLE_ZOOM
}

function mutationInsideHost(record: MutationRecord, host: Element): boolean {
  if (record.target === host || host.contains(record.target)) return true
  const root = record.target.getRootNode()
  return root instanceof ShadowRoot && root.host === host
}

function opensAbovePage(element: Element): boolean {
  if (Element.prototype.hasAttribute.call(element, 'popover') && selectorState(element, ':popover-open') !== 'no') return true
  return element.tagName === 'DIALOG' && Element.prototype.hasAttribute.call(element, 'open') && selectorState(element, ':modal') !== 'no'
}

function layerOpenInTree(root: Document | ShadowRoot, prompt: Element | null): boolean {
  for (const candidate of rootElements(root, '[popover], dialog[open]')) {
    if (candidate !== prompt && opensAbovePage(candidate)) return true
  }
  for (const element of rootElements(root, '*')) {
    if (element.shadowRoot && layerOpenInTree(element.shadowRoot, prompt)) return true
  }
  return false
}

export function insidePageLayer(field: Element): boolean {
  const fullscreen = documentProperty('fullscreenElement')
  let node: Node | null = field
  while (node) {
    if (node instanceof Element && (node === fullscreen || opensAbovePage(node))) return true
    node = composedParentNode(node)
  }
  return false
}

export function createReleaseGate(onChange: () => void): ReleaseGate {
  let observer: IntersectionObserver | null = null
  let mutationObserver: MutationObserver | null = null
  let observed: Element | null = null
  let shown: Element | null = null
  let supported = false
  let lastVisible = false
  let confirmed = false
  let pressed = false
  let readingPending = false
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  let nextReading: ReturnType<typeof setTimeout> | undefined
  let freshWaiters: Array<(visible: boolean) => void> = []

  function settleFresh(visible: boolean) {
    const waiters = freshWaiters
    freshWaiters = []
    for (const settle of waiters) settle(visible)
  }

  function clearHold() {
    if (holdTimer === undefined) return
    clearTimeout(holdTimer)
    holdTimer = undefined
  }

  function disarm() {
    clearHold()
    if (!confirmed) return
    confirmed = false
    onChange()
  }

  function hold() {
    clearHold()
    holdTimer = setTimeout(() => {
      holdTimer = undefined
      if (!lastVisible) return
      if (documentProperty('visibilityState') !== 'visible') return
      if (pageLayerOpen()) return
      confirmed = true
      onChange()
    }, VISIBLE_HOLD_MS)
  }

  function onEntries(entries: IntersectionObserverEntry[]) {
    readingPending = false
    const entry = entries[entries.length - 1]
    if (!entry) return
    if (entry.isVisible === undefined) {
      settleFresh(false)
      if (!supported) return
      supported = false
      disarm()
      onChange()
      return
    }
    clearTimeout(nextReading)
    nextReading = entry.isIntersecting ? setTimeout(requestReading, NEXT_READING_MS) : undefined
    lastVisible = entry.isVisible === true && paintedReadably(entry)
    if (!lastVisible) {
      pressed = false
      settleFresh(false)
      disarm()
      onChange()
      return
    }
    settleFresh(openNow())
    if (!confirmed) hold()
  }

  function requestReading() {
    if (!observer || !shown || readingPending) return
    readingPending = true
    observer.unobserve(shown)
    observer.observe(shown)
  }

  function flushPendingEntries() {
    if (!observer || typeof observer.takeRecords !== 'function') return
    let entries: IntersectionObserverEntry[]
    try {
      entries = observer.takeRecords()
    } catch {
      return
    }
    if (entries.length > 0) onEntries(entries)
  }

  function invalidate() {
    lastVisible = false
    disarm()
    requestReading()
  }

  function onMutations(records: MutationRecord[]) {
    const host = observed
    if (!host) return
    if (records.some((record) => !mutationInsideHost(record, host))) invalidate()
  }

  function pageLayerOpen(): boolean {
    return Boolean(documentProperty('fullscreenElement')) || layerOpenInTree(document, observed)
  }

  function onLayerChange() {
    disarm()
    if (lastVisible) hold()
  }

  function openNow(): boolean {
    return (
      supported &&
      confirmed &&
      documentProperty('visibilityState') === 'visible' &&
      !pageLayerOpen()
    )
  }

  return {
    get supported() {
      return supported
    },
    observe(host: Element, card: Element) {
      if (observed) return
      observed = host
      shown = card
      try {
        observer = new IntersectionObserver(onEntries, {
          trackVisibility: true,
          delay: OBSERVER_DELAY_MS,
          threshold: [0, SMALLEST_SHOWN_SHARE],
        })
      } catch {
        observer = null
        onChange()
        return
      }
      supported = true
      observer.observe(card)
      mutationObserver = new MutationObserver(onMutations)
      mutationObserver.observe(documentProperty('documentElement'), {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: VISIBILITY_ATTRIBUTES,
      })
      const addDocumentListener = documentMethod('addEventListener')
      addDocumentListener('toggle', onLayerChange, true)
      addDocumentListener('fullscreenchange', onLayerChange, true)
      addDocumentListener('visibilitychange', onLayerChange, true)
      onChange()
    },
    rearm() {
      disarm()
      if (observed && shown && promptUnsafeForRelease(observed, shown)) {
        lastVisible = false
        return
      }
      if (supported && lastVisible) hold()
    },
    isOpen() {
      return openNow()
    },
    press(event: Event) {
      flushPendingEntries()
      pressed = event.isTrusted && openNow()
    },
    allowsClick(event: MouseEvent) {
      flushPendingEntries()
      const begunHere = pressed || event.detail === 0
      pressed = false
      if (!begunHere || !openNow()) return false
      if (event.type !== 'click' || event.isTrusted !== true) return false
      if (!observed || !shown || promptUnsafeForRelease(observed, shown)) return false
      const bounds = event.detail === 0 ? observed.getBoundingClientRect() : null
      const pointX = bounds ? bounds.left + bounds.width / 2 : event.clientX
      const pointY = bounds ? bounds.top + bounds.height / 2 : event.clientY
      let hit: Element | null = null
      try {
        hit = documentMethod('elementFromPoint')(pointX, pointY)
      } catch {
        return false
      }
      return hit !== null && (hit === observed || observed.contains(hit))
    },
    confirmFresh() {
      if (!observer || !observed || !shown || !openNow()) return Promise.resolve(false)
      const target = observed
      const card = shown
      const reading = observer
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          freshWaiters = freshWaiters.filter((waiter) => waiter !== settle)
          resolve(false)
        }, FRESH_READING_TIMEOUT_MS)
        const settle = (visible: boolean) => {
          clearTimeout(timer)
          resolve(visible && observed === target && !promptUnsafeForRelease(target, card))
        }
        freshWaiters.push(settle)
        readingPending = true
        reading.unobserve(card)
        reading.observe(card)
      })
    },
    invalidate,
    destroy() {
      settleFresh(false)
      clearHold()
      clearTimeout(nextReading)
      nextReading = undefined
      observer?.disconnect()
      observer = null
      mutationObserver?.disconnect()
      mutationObserver = null
      observed = null
      shown = null
      supported = false
      confirmed = false
      pressed = false
      lastVisible = false
      readingPending = false
      const removeDocumentListener = documentMethod('removeEventListener')
      removeDocumentListener('toggle', onLayerChange, true)
      removeDocumentListener('fullscreenchange', onLayerChange, true)
      removeDocumentListener('visibilitychange', onLayerChange, true)
    },
  }
}

function selectorState(element: Element, selector: string): 'yes' | 'no' | 'unknown' {
  try {
    return element.matches(selector) ? 'yes' : 'no'
  } catch {
    return 'unknown'
  }
}
