import {
  PASSKEY_ANSWER_EVENT, PASSKEY_CANCEL_EVENT, PASSKEY_PORT, PASSKEY_REQUEST_EVENT, readEvent, sendEvent,
  type PasskeyPageRequest,
} from './messages'

const UNUSED_CREDENTIAL_ID = 'A'.repeat(22)

type CredentialSignals = { signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void> }

interface OpenRequest {
  id: string
  port?: chrome.runtime.Port
}

async function browserAllowsPasskeysHere(): Promise<boolean> {
  const signals = PublicKeyCredential as unknown as CredentialSignals
  if (!signals.signalUnknownCredential) return true
  try {
    await signals.signalUnknownCredential({ rpId: location.hostname, credentialId: UNUSED_CREDENTIAL_ID })
    return true
  } catch {
    return false
  }
}

export function relayPasskeyRequests(
  connect = () => chrome.runtime.connect({ name: PASSKEY_PORT }),
  allowedHere = browserAllowsPasskeysHere,
): void {
  let open: OpenRequest | null = null

  async function relay(event: Event) {
    const request = readEvent<PasskeyPageRequest>(event)
    const id = request?.id
    if (typeof id !== 'string' || open?.id === id) return
    event.preventDefault()
    const answerPage = (answer: unknown) => sendEvent(PASSKEY_ANSWER_EVENT, { id, answer })
    if (open || navigator.userActivation?.isActive !== true) {
      answerPage(null)
      return
    }
    const asking: OpenRequest = { id }
    open = asking
    const finish = (answer: unknown) => {
      if (open !== asking) return
      open = null
      answerPage(answer)
    }
    if (!await allowedHere()) return finish(null)
    if (open !== asking) return
    try {
      const port = connect()
      asking.port = port
      port.onMessage.addListener((message: { answer?: unknown }) => {
        finish(message?.answer ?? null)
        port.disconnect()
      })
      port.onDisconnect.addListener(() => finish(null))
      port.postMessage({ operation: request?.operation, passkey: request?.passkey })
    } catch {
      finish(null)
    }
  }

  function cancel(event: Event) {
    const id = readEvent<{ id: string }>(event)?.id
    if (!open || open.id !== id) return
    const { port } = open
    open = null
    port?.disconnect()
  }

  document.addEventListener(PASSKEY_REQUEST_EVENT, relay)
  document.addEventListener(PASSKEY_CANCEL_EVENT, cancel)
}
