import type { Page } from 'playwright-core'

export async function installEnrollment(page: Page) {
  await page.evaluate(async () => {
    const encode = (raw: ArrayBuffer) =>
      btoa(String.fromCharCode(...new Uint8Array(raw))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const decode = (value: string) =>
      Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    const { subtle } = crypto
    const encoder = new TextEncoder()
    const label = 'sesame-browser-v10'
    const desktop = await subtle.generateKey('X25519', false, ['deriveBits']) as CryptoKeyPair
    const value = encode(await subtle.exportKey('raw', desktop.publicKey))
    let commitment = ''
    async function derive(bytes: ArrayBuffer, info: string) {
      const key = await subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits'])
      return subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(label), info: encoder.encode(info) }, key, 256)
    }
    const runtime = chrome.runtime as unknown as { connectNative: unknown }
    runtime.connectNative = () => {
      let send: (message: unknown) => void
      return {
        onMessage: { addListener(listener: typeof send) { send = listener } },
        onDisconnect: { addListener() {} },
        disconnect() {},
        async postMessage({ version, body }: { version: number; body: Record<string, string> }) {
          if (version !== 10) throw new Error('Expected enrollment')
          if (body.type === 'offer') {
            commitment = body.commit
            return send({ version, result: 'offer', value })
          }
          const context = [label, 'pair', commitment, value].join('/')
          const committed = encoder.encode([label, 'commit', body.id, body.exchange].join('/'))
          const verifier = await subtle.importKey('raw', decode(body.id), 'Ed25519', false, ['verify'])
          if (body.type !== 'pair' || !commitment || encode(await subtle.digest('SHA-256', committed)) !== commitment
            || !await subtle.verify('Ed25519', verifier, decode(body.signature), encoder.encode(context))) {
            throw new Error('Wrong enrollment transcript')
          }
          commitment = ''
          const peer = await subtle.importKey('raw', decode(body.exchange), 'X25519', false, [])
          const shared = await subtle.deriveBits({ name: 'X25519', public: peer }, desktop.privateKey, 256)
          const secret = await derive(shared, context)
          const compare = new Uint8Array(await derive(secret, 'compare')).slice(0, 6)
          const expected = Array.from(compare, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
          if (!document.body.innerText.replaceAll(' ', '').includes(expected)) throw new Error('Incorrect comparison')
          send({ version, result: 'paired', value: encode(await derive(secret, 'paired')) })
        },
      }
    }
  })
}

export function inspectProfile(page: Page, clear = false) {
  return page.evaluate((reset) => new Promise<boolean>((resolve, reject) => {
    const open = indexedDB.open('sesame-browser-pairing', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('keys')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('keys', reset ? 'readwrite' : 'readonly')
      const store = tx.objectStore('keys')
      if (reset) store.clear()
      const op = store.get('desktop')
      tx.oncomplete = () => {
        db.close()
        const record = op.result
        if (!record) return resolve(false)
        if (record.signer.extractable !== false || record.secret.extractable !== false
          || record.signer.algorithm.name !== 'Ed25519' || record.secret.algorithm.name !== 'HKDF') {
          return reject(new Error('Invalid stored profile'))
        }
        resolve(true)
      }
      tx.onabort = () => reject(tx.error)
    }
  }), clear)
}
