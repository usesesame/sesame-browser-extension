import { vi } from 'vitest'

export interface StubVisibilityEntry {
  isVisible?: boolean
  isIntersecting: boolean
  intersectionRatio?: number
  height?: number
}

const PROMPT_HEIGHT = 44

function completeEntry(entry: StubVisibilityEntry, target: Element | undefined): IntersectionObserverEntry {
  if (target) Object.defineProperty(target, 'offsetHeight', { configurable: true, value: PROMPT_HEIGHT })
  return {
    intersectionRatio: entry.isIntersecting ? 1 : 0,
    boundingClientRect: { height: entry.height ?? PROMPT_HEIGHT },
    target,
    ...entry,
  } as unknown as IntersectionObserverEntry
}

export class StubVisibilityObserver {
  static instances: StubVisibilityObserver[] = []

  readonly options: IntersectionObserverInit | undefined
  readonly observed: Element[] = []
  readonly unobserved: Element[] = []
  reading: StubVisibilityEntry = { isVisible: true, isIntersecting: true }
  private readonly callback: IntersectionObserverCallback
  private readonly active = new Set<Element>()
  private readonly queued: IntersectionObserverEntry[] = []

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = callback
    this.options = options
    StubVisibilityObserver.instances.push(this)
  }

  observe(target: Element) {
    const forced = !this.active.has(target) && this.observed.includes(target)
    this.active.add(target)
    this.observed.push(target)
    if (!forced) return
    queueMicrotask(() => this.report(this.reading))
  }

  unobserve(target: Element) {
    this.unobserved.push(target)
    this.active.delete(target)
  }

  disconnect() {
    this.active.clear()
  }

  takeRecords(): IntersectionObserverEntry[] {
    return this.queued.splice(0)
  }

  queue(entry: StubVisibilityEntry) {
    this.queued.push(completeEntry(entry, this.observed[this.observed.length - 1]))
  }

  report(entry: StubVisibilityEntry) {
    this.reading = entry
    this.callback([completeEntry(entry, this.observed[this.observed.length - 1])], this as unknown as IntersectionObserver)
  }
}

export function stubVisibilityObserver(): void {
  StubVisibilityObserver.instances = []
  vi.stubGlobal('IntersectionObserver', StubVisibilityObserver)
  const documentPrototype = Object.getPrototypeOf(document) as {
    elementFromPoint: (x: number, y: number) => Element | null
  }
  documentPrototype.elementFromPoint = function elementFromPoint() {
    const observer = StubVisibilityObserver.instances[StubVisibilityObserver.instances.length - 1]
    const card = observer?.observed[observer.observed.length - 1]
    const root = card?.getRootNode()
    return root instanceof ShadowRoot ? root.host : card ?? null
  }
}

export function trustedPress(element: Element): void {
  const event = new Event('pointerdown', { bubbles: true, cancelable: true, composed: true })
  Object.defineProperty(event, 'isTrusted', { value: true })
  element.dispatchEvent(event)
}

export function trustedClick(element: Element, init: MouseEventInit = {}, pressedFirst = true): void {
  if (pressedFirst && init.detail !== 0) trustedPress(element)
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    composed: true,
    detail: 1,
    clientX: 40,
    clientY: 30,
    ...init,
  })
  Object.defineProperty(event, 'isTrusted', { value: true })
  element.dispatchEvent(event)
}

export function visibilityObserver(): StubVisibilityObserver {
  const observer = StubVisibilityObserver.instances[StubVisibilityObserver.instances.length - 1]
  if (!observer) throw new Error('no visibility observer was created')
  return observer
}
