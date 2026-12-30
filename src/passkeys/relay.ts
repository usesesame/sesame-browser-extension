import {
  PASSKEY_ANSWER_EVENT, PASSKEY_CANCEL_EVENT, PASSKEY_PORT, PASSKEY_REQUEST_EVENT, readEvent, sendEvent,
  type PasskeyPageRequest,
} from './messages'

export function relayPasskeyRequests(connect = () => chrome.runtime.connect({ name: PASSKEY_PORT })): void {
  const open = new Map<string, chrome.runtime.Port>()

  function relay(event: Event) {
    const request = readEvent<PasskeyPageRequest>(event)
    const id = request?.id
    if (typeof id !== 'string' || open.has(id)) return
    const finish = (answer: unknown) => {
      open.delete(id)
      sendEvent(PASSKEY_ANSWER_EVENT, { id, answer })
    }
    if (navigator.userActivation?.isActive !== true) return finish(null)
    try {
      const port = connect()
      open.set(id, port)
      port.onMessage.addListener((message: { answer?: unknown }) => {
        finish(message?.answer ?? null)
        port.disconnect()
      })
      port.onDisconnect.addListener(() => { if (open.has(id)) finish(null) })
      port.postMessage({ operation: request?.operation, passkey: request?.passkey })
    } catch {
      finish(null)
    }
  }

  function cancel(event: Event) {
    const id = readEvent<{ id: string }>(event)?.id
    if (typeof id !== 'string') return
    open.get(id)?.disconnect()
    open.delete(id)
  }

  document.addEventListener(PASSKEY_REQUEST_EVENT, relay)
  document.addEventListener(PASSKEY_CANCEL_EVENT, cancel)
}
