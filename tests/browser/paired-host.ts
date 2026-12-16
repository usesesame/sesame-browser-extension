import type { Worker } from 'playwright-core'

type DesktopState = 'offline' | 'locked' | 'ready'
type TestWorker = typeof globalThis & {
  testDesktop: { state: DesktopState; activations: number }
  __sesameDeferred?: { connectNative: (name: string) => chrome.runtime.Port }
}

export async function pairTestHost(worker: Worker, initial: DesktopState = 'ready') {
  await worker.evaluate(async (state: DesktopState) => {
    const desktop = { state, activations: 0 }
    const target = globalThis as TestWorker
    target.testDesktop = desktop
    const encode = (raw: ArrayBuffer | Uint8Array) =>
      btoa(String.fromCharCode(...new Uint8Array(raw))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const decode = (value: string) =>
      Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    const encoder = new TextEncoder()
    const label = 'sesame-browser-v10'
    const { subtle } = crypto
    const signing = await subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair
    const id = encode(await subtle.exportKey('raw', signing.publicKey))
    const secret = await subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'HKDF', false, ['deriveBits'])
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('sesame-browser-pairing', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('keys')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction('keys', 'readwrite')
        tx.objectStore('keys').put({ id, secret, signer: signing.privateKey }, 'desktop')
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onabort = () => reject(tx.error)
      }
    })
    function derive(info: string) {
      return subtle.deriveBits({ name: 'HKDF', salt: encoder.encode(label), hash: 'SHA-256', info: encoder.encode(info) }, secret, 256)
    }
    const runtime = chrome.runtime as unknown as { connectNative: (name: string) => chrome.runtime.Port }
    const connect = target.__sesameDeferred?.connectNative ?? runtime.connectNative
    runtime.connectNative = (name) => {
      const inner = connect(name)
      const listeners = new Set<(message: unknown) => void>()
      const send = (message: unknown) => listeners.forEach((listener) => listener(message))
      let context = ''
      const params = () => ({ name: 'AES-GCM', iv: new Uint8Array(12), additionalData: encoder.encode(context) })
      inner.onMessage.addListener(async (message: unknown) => {
        if (!context) return send(message)
        const key = await subtle.importKey('raw', await derive('reply/' + context), 'AES-GCM', false, ['encrypt'])
        send({ version: 10, result: 'sealed', value: encode(await subtle.encrypt(params(), key, encoder.encode(JSON.stringify(message)))) })
      })
      return {
        ...inner,
        onMessage: {
          addListener(listener: (message: unknown) => void) { listeners.add(listener) },
          removeListener(listener: (message: unknown) => void) { listeners.delete(listener) },
        },
        async postMessage(frame: { version: number; type?: string; body: Record<string, string> }) {
          if (frame.type === 'activate' && desktop.state !== 'ready') {
            desktop.activations += 1
            desktop.state = 'locked'
            return send({ ...frame, type: 'activated', opened: true })
          }
          if (frame.type === 'capabilities' && desktop.state === 'locked') {
            return send({ ...frame, installed: true, desktopAvailable: true, locked: true })
          }
          if (frame.type === 'activate') return inner.postMessage(frame)
          const b = frame.body
          if (frame.version !== 10 || b.id !== id) throw new Error('Unpaired request')
          if (b.type === 'challenge' && !context) {
            if (desktop.state !== 'ready') {
              return send({ version: 10, result: desktop.state === 'offline' ? 'offline' : 'refused', value: '' })
            }
            const proof = crypto.getRandomValues(new Uint8Array(64))
            context = [label, id, b.client, encode(proof.slice(0, 32))].join('/')
            proof.set(new Uint8Array(await derive('challenge/' + context)), 32)
            return send({ version: 10, result: 'challenge', value: encode(proof) })
          }
          if (b.type !== 'sealed' || context !== [label, id, b.client, b.nonce].join('/')
            || !await subtle.verify('Ed25519', signing.publicKey, decode(b.signature), encoder.encode(context + '/' + b.ciphertext))) {
            throw new Error('Unauthenticated request')
          }
          const key = await subtle.importKey('raw', await derive('request/' + context), 'AES-GCM', false, ['decrypt'])
          const plain = await subtle.decrypt(params(), key, decode(b.ciphertext))
          inner.postMessage(JSON.parse(new TextDecoder().decode(plain)))
        },
      } as unknown as chrome.runtime.Port
    }
  }, initial)
  return {
    activations: () => worker.evaluate(() => (globalThis as TestWorker).testDesktop.activations),
    unlock: () => worker.evaluate(() => { (globalThis as TestWorker).testDesktop.state = 'ready' }),
  }
}
