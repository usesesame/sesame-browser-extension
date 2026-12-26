import { documentMethod, documentProperty } from '../shared/dom'
import './main'

type OverlayApi = typeof globalThis & {
  sesameAttachInlineButton?: () => (() => void) | undefined
  sesameDetachInlineButton?: (() => void) | undefined
  sesameOverlayLoadGeneration?: number
}

const api = globalThis as OverlayApi
const loadGeneration = (api.sesameOverlayLoadGeneration ?? 0) + 1
api.sesameOverlayLoadGeneration = loadGeneration

async function attach() {
  try {
    const policy = await chrome.runtime.sendMessage({ type: 'sesame:inline-policy' })
    if (policy?.enabled !== true || api.sesameOverlayLoadGeneration !== loadGeneration) return
  } catch {
    return
  }
  if (api.sesameDetachInlineButton) return
  api.sesameDetachInlineButton = api.sesameAttachInlineButton?.()
}

if (documentProperty('readyState') === 'loading') {
  documentMethod('addEventListener')('DOMContentLoaded', () => { void attach() }, { once: true })
} else {
  void attach()
}
