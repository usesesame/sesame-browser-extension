import { PAIRED_PROTOCOL_VERSION } from '../protocol/native'
import { isRecord } from '../shared/values'

type Exchange = (body: Record<string, string>) => Promise<unknown>
type Keys = { id: string; signer: CryptoKey; secret: CryptoKey }

const encoder = new TextEncoder()
const label = 'sesame-browser-v10'

function encode(bytes: ArrayBuffer | Uint8Array): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decode(value: string, size?: number) {
  if (!/^[\w-]+$/.test(value) || value.length > 22000) throw new Error('Invalid frame')
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
  if (encode(bytes) !== value || size !== undefined && bytes.length !== size) throw new Error('Invalid encoding')
  return bytes
}

function reply(raw: unknown, result: string) {
  if (!isRecord(raw) || raw.version !== PAIRED_PROTOCOL_VERSION || raw.result !== result || typeof raw.value !== 'string'
    || Object.keys(raw).length !== 3) throw new Error('Unverified browser connection')
  return raw.value
}

async function derive(key: CryptoKey, info: string) {
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(label), info: encoder.encode(info) }, key, 256)
}

async function aes(secret: CryptoKey, info: string, usage: 'encrypt' | 'decrypt') {
  const raw = await derive(secret, info)
  try {
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage])
  } finally {
    new Uint8Array(raw).fill(0)
  }
}

async function sign(key: CryptoKey, text: string) {
  return encode(await crypto.subtle.sign('Ed25519', key, encoder.encode(text)))
}

export async function pairingCommitment(id: string, exchange: string) {
  return encode(await crypto.subtle.digest('SHA-256', encoder.encode(`${label}/commit/${id}/${exchange}`)))
}

export async function beginPairing(exchangeFrame: Exchange) {
  const signing = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair
  const agreement = await crypto.subtle.generateKey('X25519', false, ['deriveBits']) as CryptoKeyPair
  const id = encode(await crypto.subtle.exportKey('raw', signing.publicKey))
  const exchange = encode(await crypto.subtle.exportKey('raw', agreement.publicKey))
  const commit = await pairingCommitment(id, exchange)
  const desktop = reply(await exchangeFrame({ type: 'offer', commit }), 'offer')
  const peer = await crypto.subtle.importKey('raw', decode(desktop, 32), 'X25519', false, [])
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: peer }, agreement.privateKey, 256)
  const context = `${label}/pair/${commit}/${desktop}`
  const seed = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits'])
  new Uint8Array(shared).fill(0)
  const raw = await derive(seed, context)
  const secret = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits'])
  new Uint8Array(raw).fill(0)
  const digits = new Uint8Array(await derive(secret, 'compare')).slice(0, 6)
  const code = Array.from(digits, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g)!.join(' ')
  let used = false
  return {
    code,
    async finish(): Promise<Keys> {
      if (used) throw new Error('Pair again')
      used = true
      const signature = await sign(signing.privateKey, context)
      const proof = reply(await exchangeFrame({ type: 'pair', id, exchange, signature }), 'paired')
      if (proof !== encode(await derive(secret, 'paired'))) throw new Error('Incorrect pairing proof')
      return { id, signer: signing.privateKey, secret }
    },
  }
}

export async function pairedExchange(keys: Keys, request: unknown, exchange: Exchange): Promise<unknown> {
  const { id, secret, signer } = keys
  const client = encode(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = decode(reply(await exchange({ type: 'challenge', id, client }), 'challenge'), 64)
  const nonce = encode(challenge.slice(0, 32))
  const context = `${label}/${id}/${client}/${nonce}`
  if (encode(challenge.slice(32)) !== encode(await derive(secret, `challenge/${context}`))) throw new Error('Invalid challenge')
  const params = { name: 'AES-GCM', iv: new Uint8Array(12), additionalData: encoder.encode(context) }
  const key = await aes(secret, `request/${context}`, 'encrypt')
  const bytes = encoder.encode(JSON.stringify(request))
  if (bytes.length > 16384) throw new Error('Request too large')
  const ciphertext = encode(await crypto.subtle.encrypt(params, key, bytes))
  bytes.fill(0)
  const signature = await sign(signer, `${context}/${ciphertext}`)
  const sealed = reply(await exchange({ type: 'sealed', id, client, nonce, ciphertext, signature }), 'sealed')
  const response = await aes(secret, `reply/${context}`, 'decrypt')
  const clear = await crypto.subtle.decrypt(params, response, decode(sealed))
  try {
    if (clear.byteLength > 16384) throw new Error('Response too large')
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clear))
  } finally {
    new Uint8Array(clear).fill(0)
  }
}

export async function profileKeys(save?: Keys): Promise<Keys | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('sesame-browser-pairing', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('keys')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(new Error('Browser storage unavailable'))
  })
  try {
    return await new Promise<Keys | undefined>((resolve, reject) => {
      const tx = db.transaction('keys', save ? 'readwrite' : 'readonly')
      const store = tx.objectStore('keys')
      const operation = save ? store.put(save, 'desktop') : store.get('desktop')
      tx.oncomplete = () => {
        const keys = save ?? operation.result
        if (keys !== undefined && (!isRecord(keys) || typeof keys.id !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(keys.id)
          || !(keys.secret instanceof CryptoKey) || keys.secret.extractable || keys.secret.algorithm.name !== 'HKDF'
          || !(keys.signer instanceof CryptoKey) || keys.signer.extractable || keys.signer.algorithm.name !== 'Ed25519')) {
          return reject(new Error('Invalid browser pairing'))
        }
        resolve(keys as Keys | undefined)
      }
      tx.onabort = () => reject(new Error('Browser storage unavailable'))
    })
  } finally {
    db.close()
  }
}
