import type { NativePort } from './chrome'
import { beginPairing, pairedExchange, profileKeys } from './pairing'
import { isNativeRequest, makeRequest, NATIVE_HOST, PAIRED_PROTOCOL_VERSION, safeNativeResponse } from '../protocol/native'
import { isRecord } from '../shared/values'

export function pairedPort(port: NativePort, load = profileKeys): NativePort {
  let stopped = false
  let used = false
  let pending: { accept: (response: unknown) => void; reject: () => void } | undefined
  const replies = new Set<(response: unknown) => void>()
  const failures = new Set<() => void>()
  let failure: string | undefined
  let unlockedDuringChallenge = false

  function stop() {
    stopped = true
    pending?.reject()
    pending = undefined
  }

  port.onDisconnect.addListener(() => {
    stop()
    for (const listener of failures) listener()
  })
  port.onMessage.addListener((response) => {
    const current = pending
    pending = undefined
    if (current && !stopped) current.accept(response)
  })

  async function send(body: Record<string, string>) {
    const raw = await post({ version: PAIRED_PROTOCOL_VERSION, body })
    if (body.type === 'challenge' && isRecord(raw) && raw.version === PAIRED_PROTOCOL_VERSION
      && raw.value === '' && Object.keys(raw).length === 3) {
      if (raw.result === 'offline') failure = 'desktop-unavailable'
      if (raw.result === 'refused' && !unlockedDuringChallenge) {
        const probe = makeRequest('capabilities')
        const status = safeNativeResponse(await post(probe), probe)
        if (status.ok && 'capabilities' in status) {
          if (status.capabilities.locked === true) failure = 'vault-locked'
          if (status.capabilities.locked === false) unlockedDuringChallenge = true
        }
      }
    }
    return raw
  }

  function post(message: unknown) {
    return new Promise<unknown>((accept, reject) => {
      if (stopped || pending) return reject(new Error('Closed browser connection'))
      pending = { accept, reject: () => reject(new Error('Connection interrupted')) }
      port.postMessage(message)
    })
  }

  async function relay(request: unknown) {
    if (!isRecord(request)) throw new Error('Invalid request')
    const probe = { type: request.type, version: request.version, requestId: request.requestId }
    if (request.type === 'activate' || request.type === 'capabilities') {
      if (!isNativeRequest(probe)) throw new Error('Invalid setup request')
      if (request.type === 'activate') return post(probe)
    }
    const keys = await load()
    if (!keys) {
      if (request.type === 'capabilities' && isNativeRequest(probe)) {
        const status = safeNativeResponse(await post(probe), probe)
        if (!status.ok) failure = status.code
        else if ('capabilities' in status) {
          if (!status.capabilities.desktopAvailable) failure = 'desktop-unavailable'
          else failure = status.capabilities.locked ? 'pairing-locked' : 'pairing-required'
        }
      }
      throw new Error('Pair this browser')
    }
    try {
      const write = ['save', 'create', 'change', 'pending'].includes(String(request.type))
      const exchange = () => pairedExchange(keys, request, (body) => {
        if (write && body.type === 'sealed') failure = 'write-unconfirmed'
        return send(body)
      })
      const response = await exchange().catch((error: unknown) => {
        if (stopped || !unlockedDuringChallenge) throw error
        return exchange()
      })
      failure = undefined
      return response
    } catch (error) {
      if (request.type === 'capabilities') {
        if (failure === 'desktop-unavailable') return { ...probe, installed: true, desktopAvailable: false }
        if (failure === 'vault-locked') return { ...probe, installed: true, desktopAvailable: true, locked: true }
      }
      throw error
    }
  }

  return {
    name: port.name,
    get failure() { return failure },
    postMessage(request) {
      if (used || stopped) throw new Error('Closed browser connection')
      used = true
      void relay(request).then((response) => {
        if (!stopped) for (const listener of replies) listener(response)
      }, () => {
        if (stopped) return
        failure ??= isRecord(request) && request.type === 'capabilities' ? 'pairing-unconfirmed' : 'pairing-required'
        for (const listener of failures) listener()
      })
    },
    disconnect() { stop(); port.disconnect() },
    onMessage: {
      addListener(listener) { replies.add(listener) },
      removeListener(listener) { replies.delete(listener) },
    },
    onDisconnect: {
      addListener(listener) { failures.add(listener) },
      removeListener(listener) { failures.delete(listener) },
    },
  }
}

export function startPairing(signal: AbortSignal) {
  return beginPairing((body) => new Promise<unknown>((resolve, reject) => {
    signal.throwIfAborted()
    const port = chrome.runtime.connectNative(NATIVE_HOST)
    const timeout = setTimeout(cancel, body.type === 'offer' ? 5000 : 120000)
    function close() {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      port.disconnect()
    }
    function cancel() {
      reject(new Error('Pairing interrupted'))
      close()
    }
    signal.addEventListener('abort', cancel, { once: true })
    port.onMessage.addListener((reply) => { resolve(reply); close() })
    port.onDisconnect.addListener(() => { void chrome.runtime.lastError; cancel() })
    try { port.postMessage({ version: PAIRED_PROTOCOL_VERSION, body }) } catch { cancel() }
  }))
}
