import type { Browser } from '../platform/chrome'
import type { InlineSettings } from '../permissions/inline-access'
import { isPasskeyOperation, isPasskeyRequest } from '../protocol/passkey'
import { isRecord } from '../shared/values'
import { requestPasskey } from './native-connection'
import { contentSenderPage } from './tab-context'

export const PASSKEY_RELAY_SCRIPT_ID = 'sesame-passkeys-relay'
export const PASSKEY_PAGE_SCRIPT_ID = 'sesame-passkeys-page'

type ScriptingApi = Pick<typeof chrome.scripting,
  'getRegisteredContentScripts' | 'registerContentScripts' | 'unregisterContentScripts'>

export async function syncPasskeyScripts(scripting: ScriptingApi, origins: string[]): Promise<void> {
  const ids = [PASSKEY_RELAY_SCRIPT_ID, PASSKEY_PAGE_SCRIPT_ID]
  const registered = await scripting.getRegisteredContentScripts({ ids })
  const current = registered.length === (origins.length > 0 ? ids.length : 0)
    && registered.every((script) => [...script.matches ?? []].sort().join() === [...origins].sort().join())
  if (current) return
  if (registered.length > 0) await scripting.unregisterContentScripts({ ids: registered.map(({ id }) => id) })
  if (origins.length === 0) return
  const script = { matches: origins, runAt: 'document_start', allFrames: false, persistAcrossSessions: true } as const
  await scripting.registerContentScripts([
    { ...script, id: PASSKEY_RELAY_SCRIPT_ID, js: ['passkeys-relay.js'], world: 'ISOLATED' },
    { ...script, id: PASSKEY_PAGE_SCRIPT_ID, js: ['passkeys-page.js'], world: 'MAIN' },
  ])
}

export function answerPasskeyPort(
  browser: Browser,
  port: chrome.runtime.Port,
  loadSettings: () => Promise<InlineSettings>,
): void {
  const cancelled = new AbortController()
  let started = false
  port.onDisconnect.addListener(() => cancelled.abort())
  port.onMessage.addListener((message: unknown) => {
    if (started) return
    started = true
    void answerPasskey(browser, port.sender, message, loadSettings, cancelled.signal)
      .catch(() => null)
      .then((answer) => { if (!cancelled.signal.aborted) port.postMessage({ answer }) })
  })
}

async function answerPasskey(
  browser: Browser,
  sender: chrome.runtime.MessageSender | undefined,
  message: unknown,
  loadSettings: () => Promise<InlineSettings>,
  signal: AbortSignal,
) {
  const page = sender ? contentSenderPage(sender) : null
  if (!page || (sender?.origin !== undefined && sender.origin !== page.origin)) return null
  if (!isRecord(message) || !isPasskeyOperation(message.operation) || !isPasskeyRequest(message.passkey, message.operation)) return null
  const settings = await loadSettings()
  if (!settings.passkeysEnabled || settings.pausedOrigins.includes(page.origin)) return null
  const result = await requestPasskey(browser, page.origin, message.operation, message.passkey, { signal })
  return result.ok ? result.passkey : null
}
