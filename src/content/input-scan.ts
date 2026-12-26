// Walks the light DOM and open shadow roots; closed shadow roots are unreachable by design.
export interface InputScanOptions {
  visit?: (element: Element) => void
  maxDepth?: number
  maxNodes?: number
}

export interface InputScanResult {
  inputs: HTMLInputElement[]
  shadowRoots: ShadowRoot[]
  truncated: boolean
}

export type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

export interface FormControlScanResult extends InputScanResult {
  controls: FormControl[]
}

export type ScanRoot = Document | ShadowRoot | Element

export const DEFAULT_MAX_SCAN_DEPTH = 8
export const DEFAULT_MAX_SCAN_NODES = 50_000

interface PendingRoot {
  root: ScanRoot
  depth: number
}

export function collectInputs(root: ScanRoot, options: InputScanOptions = {}): InputScanResult {
  const { inputs, shadowRoots, truncated } = walkControls(root, options, false)
  return { inputs, shadowRoots, truncated }
}

export function collectFormControls(root: ScanRoot, options: InputScanOptions = {}): FormControlScanResult {
  return walkControls(root, options, true)
}

function walkControls(
  root: ScanRoot,
  options: InputScanOptions,
  withControls: false,
): InputScanResult
function walkControls(
  root: ScanRoot,
  options: InputScanOptions,
  withControls: true,
): FormControlScanResult
function walkControls(
  root: ScanRoot,
  options: InputScanOptions,
  withControls: boolean,
): InputScanResult | FormControlScanResult {
  const maxDepth = scanLimit(options.maxDepth, DEFAULT_MAX_SCAN_DEPTH)
  const maxNodes = scanLimit(options.maxNodes, DEFAULT_MAX_SCAN_NODES)
  const inputs: HTMLInputElement[] = []
  const controls: FormControl[] = []
  const shadowRoots: ShadowRoot[] = []
  const pending: PendingRoot[] = [{ root, depth: 0 }]
  let visited = 0

  for (let index = 0; index < pending.length; index++) {
    const current = pending[index]
    const walkerDocument = current.root.ownerDocument ?? document
    const walker = walkerDocument.createTreeWalker(current.root, NodeFilter.SHOW_ELEMENT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (visited >= maxNodes) {
        return withControls
          ? { inputs, controls, shadowRoots, truncated: true }
          : { inputs, shadowRoots, truncated: true }
      }
      visited += 1
      const element = node as Element
      const tag = element.localName
      options.visit?.(element)
      if (tag === 'input' && node instanceof HTMLInputElement) {
        inputs.push(node)
        if (withControls) controls.push(node)
      } else if (withControls && ((tag === 'select' && node instanceof HTMLSelectElement)
        || (tag === 'textarea' && node instanceof HTMLTextAreaElement))) {
        controls.push(node)
      }
      const shadowRoot = element.shadowRoot
      if (!shadowRoot || !(shadowRoot instanceof ShadowRoot)) continue
      if (current.depth >= maxDepth) {
        return withControls
          ? { inputs, controls, shadowRoots, truncated: true }
          : { inputs, shadowRoots, truncated: true }
      }
      shadowRoots.push(shadowRoot)
      pending.push({ root: shadowRoot, depth: current.depth + 1 })
    }
  }

  return withControls
    ? { inputs, controls, shadowRoots, truncated: false }
    : { inputs, shadowRoots, truncated: false }
}

export function eventTargetInput(event: Event): HTMLInputElement | null {
  const target = event.composedPath()[0] ?? event.target
  return target instanceof HTMLInputElement ? target : null
}

function scanLimit(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback
}

export function focusedControl(): FormControl | null {
  let active = document.activeElement
  for (let depth = 0; active && depth < DEFAULT_MAX_SCAN_DEPTH; depth++) {
    const inner = active.shadowRoot?.activeElement
    if (!inner) break
    active = inner
  }
  return active instanceof HTMLInputElement || active instanceof HTMLSelectElement || active instanceof HTMLTextAreaElement
    ? active : null
}

export function tokens(value: string): string[] {
  return (value ?? '').slice(0, 512).toLowerCase().split(/\s+/).filter(Boolean)
}

export function shortText(element: Element): string {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  let result = ''
  for (let i = 0; i < 32 && result.length < 512; i++) {
    const node = walker.nextNode()
    if (!node) break
    if (!(node instanceof Text)) continue
    const excluded = node.parentElement?.closest('a,script,style,textarea,select,button,[role="link"],[role="button"],[contenteditable]')
    if (!excluded || excluded === element) result += ' ' + node.substringData(0, 512 - result.length)
  }
  return result
}

export function labelText(input: FormControl): string {
  const labels = input.labels
  let text = ''
  for (let i = 0; i < 4 && labels?.[i] && text.length < 512; i++) text += ' ' + shortText(labels[i])
  return text
}

export function controlText(control: FormControl, labels = labelText(control)): string {
  return ['name', 'id', 'placeholder', 'aria-label', 'title']
    .map((key) => control.getAttribute(key)?.slice(0, 512) ?? '')
    .concat(labels).join(' ')
}
