import { describe, expect, it, vi } from 'vitest'
import { probeNativeHost, requestChange, requestCreate, requestPending, requestSave } from '../../src/background/native-connection'
import { showFillStatus } from '../../src/content/overlay'
import { generatedMessage } from '../../src/popup/generated-messages'
import type { Browser, NativePort } from '../../src/platform/chrome'
import { pairedPort } from '../../src/platform/paired-port'
import { beginPairing, pairedExchange } from '../../src/platform/pairing'

const save = { type: 'save', version: 1, requestId: 'fictional', password: 'fictional-only', origin: 'https://example.test' }
const encode = (raw: ArrayBuffer | Uint8Array) => Buffer.from(new Uint8Array(raw)).toString('base64url')
const encoder = new TextEncoder()
const label = 'sesame-browser-v10'

async function profile() {
  const { subtle } = crypto
  const signing = await subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair
  const id = encode(await subtle.exportKey('raw', signing.publicKey))
  const secret = await subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'HKDF', false, ['deriveBits'])
  const keys = { id, signer: signing.privateKey, secret }
  const derive = (info: string) => subtle.deriveBits({
    name: 'HKDF', salt: encoder.encode(label), hash: 'SHA-256', info: encoder.encode(info),
  }, secret, 256)
  let context = ''
  async function exchange(body: Record<string, string>) {
    expect(JSON.stringify(body)).not.toContain('fictional')
    if (body.type === 'challenge') {
      const proof = crypto.getRandomValues(new Uint8Array(64))
      context = [label, id, body.client, encode(proof.slice(0, 32))].join('/')
      proof.set(new Uint8Array(await derive('challenge/' + context)), 32)
      return { version: 10, result: 'challenge', value: encode(proof) }
    }
    expect(body.type).toBe('sealed')
    const key = await subtle.importKey('raw', await derive('reply/' + context), 'AES-GCM', false, ['encrypt'])
    const params = { name: 'AES-GCM', iv: new Uint8Array(12), additionalData: encoder.encode(context) }
    const value = encode(await subtle.encrypt(params, key, encoder.encode('{"saved":true}')))
    return { version: 10, result: 'sealed', value }
  }
  return { keys, exchange }
}

function transport() {
  const postMessage = vi.fn()
  let disconnected = () => {}
  let respond: (value: unknown) => void = () => {}
  const port: NativePort = {
    name: 'fictional',
    disconnect: vi.fn(),
    postMessage,
    onDisconnect: { addListener(callback) { disconnected = callback }, removeListener: vi.fn() },
    onMessage: { addListener(callback) { respond = callback }, removeListener: vi.fn() },
  }
  return { port, postMessage, drop() { disconnected() }, reply(value: unknown) { respond(value) } }
}

describe('the native transport', () => {
  it.each(['save', 'fill', 'change', 'create', 'pending', 'totp', 'card', 'identity', 'unknown'])(
    'blocks an unpaired %s before writing to the host', async (type) => {
      const raw = transport()
      const port = pairedPort(raw.port, async () => undefined)
      const disconnected = new Promise<void>((resolve) => port.onDisconnect.addListener(resolve))
      port.postMessage({ ...save, type })
      await disconnected
      expect(port.failure).toBe('pairing-required')
      expect(raw.postMessage).not.toHaveBeenCalled()
    },
  )

  it.each(['capabilities', 'activate'])('allows only public %s fields', async (type) => {
    const raw = transport()
    const port = pairedPort(raw.port, async () => undefined)
    const version = type === 'activate' ? 1 : 9
    port.postMessage({ ...save, type, version })
    await vi.waitFor(() => expect(raw.postMessage).toHaveBeenCalledExactlyOnceWith({ type, version, requestId: save.requestId }))
    port.disconnect()
  })

  it('permits a launch retry only for an exact offline reply before the vault request', async () => {
    const { keys, exchange } = await profile()
    for (const stage of ['challenge', 'sealed']) {
      for (const invalid of ['none', 'extra', 'value']) {
        const sent: string[] = []
        const browser = {
          runtime: {
            connectNative() {
              const raw = transport()
              raw.postMessage.mockImplementation((message: { body?: Record<string, string>; type: string }) => {
                const kind = message.body?.type ?? message.type
                sent.push(kind)
                if (kind === stage) {
                  raw.reply({ version: 10, result: 'offline', value: invalid === 'value' ? 'unexpected' : '', ...(invalid === 'extra' ? { extra: true } : {}) })
                } else if (message.body) {
                  void exchange(message.body).then(raw.reply)
                } else {
                  raw.reply({})
                }
              })
              return pairedPort(raw.port, async () => keys)
            },
          },
        } as unknown as Browser
        const result = await requestSave(browser, save.origin, { password: save.password, kind: 'new' })
        expect(result.ok).toBe(false)
        if (stage === 'sealed') expect(result).toEqual({ ok: false, code: 'write-unconfirmed' })
        expect(sent).toEqual(stage === 'sealed' ? ['challenge', 'sealed'] : invalid !== 'none' ? ['challenge'] : ['challenge', 'activate'])
      }
    }
  })

  it.each([
    ['create', requestCreate],
    ['change', requestChange],
  ] as const)('warns inline when the host disconnects after the sealed %s request', async (surface, request) => {
    const { keys, exchange } = await profile()
    const raw = transport()
    const sent: string[] = []
    raw.postMessage.mockImplementation(({ body }) => {
      sent.push(body.type)
      if (body.type === 'challenge') void exchange(body).then(raw.reply)
      else raw.drop()
    })
    const browser = {
      runtime: { connectNative: () => pairedPort(raw.port, async () => keys) },
    } as unknown as Browser
    const result = await request(browser, save.origin, { style: 'characters', size: 20 })
    expect(sent).toEqual(['challenge', 'sealed'])
    expect(result).toEqual({ ok: false, code: 'write-unconfirmed' })

    const present = vi.fn()
    vi.stubGlobal('sesameOverlayPresentStatus', present)
    try {
      showFillStatus({ ...result, surface })
      expect(present).toHaveBeenCalledExactlyOnceWith('Sesame did not confirm the change. Check your vault before trying again.')
      expect(present).toHaveBeenCalledWith(generatedMessage(result))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('offers the offline fill flow only to a profile that already paired', async () => {
    const { keys } = await profile()
    for (const enrolled of [false, true]) {
      const raw = transport()
      raw.postMessage.mockImplementation((message) => {
        if (enrolled) {
          expect(message.body.type).toBe('challenge')
          raw.reply({ version: 10, result: 'offline', value: '' })
        } else {
          expect(message.type).toBe('capabilities')
          raw.reply({ ...message, installed: true, desktopAvailable: false })
        }
      })
      const browser = {
        runtime: { connectNative: () => pairedPort(raw.port, async () => enrolled ? keys : undefined) },
      } as unknown as Browser
      const result = await probeNativeHost(browser)
      if (enrolled) expect(result).toMatchObject({ ok: true, capabilities: { desktopAvailable: false } })
      else expect(result).toMatchObject({ ok: false, code: 'desktop-unavailable' })
      expect(raw.postMessage).toHaveBeenCalledOnce()
    }
  })

  it.each([
    ['unlocked', 'pairing-required'],
    ['locked', 'pairing-locked'],
    ['stale', 'request-mismatch'],
    ['malformed', 'invalid-response'],
    ['storage failure', 'pairing-unconfirmed'],
  ])('reports %s status without treating the public reply as a paired connection', async (mode, code) => {
    const raw = transport()
    raw.postMessage.mockImplementation(message => raw.reply({
      ...message, installed: true, desktopAvailable: true,
      locked: mode === 'malformed' ? 'no' : mode === 'locked',
      requestId: mode === 'stale' ? 'another' : message.requestId,
    }))
    const browser = {
      runtime: { connectNative: () => pairedPort(raw.port, async () => {
        if (mode === 'storage failure') throw new Error('Storage unavailable')
        return undefined
      }) },
    } as unknown as Browser
    expect(await probeNativeHost(browser)).toMatchObject({ ok: false, code })
    expect(raw.postMessage).toHaveBeenCalledTimes(mode === 'storage failure' ? 0 : 1)
  })

  it('distinguishes a locked vault from revoked keys, malformed refusals and stale public status', async () => {
    const { keys } = await profile()
    for (const mode of ['revoked', 'invalid', 'stale', 'locked', 'unpaired']) {
      const raw = transport()
      raw.postMessage.mockImplementation((message) => {
        if (message.body) {
          raw.reply({ version: 10, result: 'refused', value: '', ...(mode === 'invalid' ? { extra: true } : {}) })
        } else {
          raw.reply({ ...message, installed: true, desktopAvailable: true, locked: mode !== 'revoked',
            requestId: mode === 'stale' ? 'unrelated' : message.requestId })
        }
      })
      const browser = {
        runtime: { connectNative: () => pairedPort(raw.port, async () => mode === 'unpaired' ? undefined : keys) },
      } as unknown as Browser
      const result = await probeNativeHost(browser)
      expect(result).toMatchObject(mode === 'locked'
        ? { ok: true, capabilities: { locked: true } }
        : { ok: false, code: mode === 'unpaired' ? 'pairing-locked' : 'pairing-unconfirmed' })
      const expectedCalls = mode === 'revoked' ? 3 : ['invalid', 'unpaired'].includes(mode) ? 1 : 2
      expect(raw.postMessage).toHaveBeenCalledTimes(expectedCalls)
    }
  })

  it.each(['fill', 'capabilities'])('requires a fresh proof if unlock overlaps a %s challenge', async (type) => {
    const { keys, exchange } = await profile()
    for (const mode of ['valid', 'forged', 'cancelled']) {
      const raw = transport()
      const port = pairedPort(raw.port, async () => keys)
      const clients: string[] = []
      const sent: string[] = []
      raw.postMessage.mockImplementation((message) => {
        sent.push(message.body?.type ?? message.type)
        if (message.type === 'capabilities') {
          raw.reply({ ...message, installed: true, desktopAvailable: true, locked: false })
          if (mode === 'cancelled') port.disconnect()
        } else if (message.body.type === 'challenge' && clients.push(message.body.client) === 1) {
          raw.reply({ version: 10, result: 'refused', value: '' })
        } else if (mode === 'forged') {
          raw.reply({ version: 10, result: 'challenge', value: encode(new Uint8Array(64)) })
        } else {
          void exchange(message.body).then(raw.reply)
        }
      })
      const received = vi.fn()
      const failed = vi.fn()
      port.onMessage.addListener(received)
      port.onDisconnect.addListener(failed)
      port.postMessage({ type, version: type === 'fill' ? 7 : 9, requestId: save.requestId })
      if (mode === 'cancelled') {
        await vi.waitFor(() => expect(raw.port.disconnect).toHaveBeenCalledOnce())
        expect(sent).toEqual(['challenge', 'capabilities'])
        continue
      }
      await vi.waitFor(() => expect(received.mock.calls.length + failed.mock.calls.length).toBe(1))
      expect(new Set(clients).size).toBe(2)
      expect(sent).toEqual(['challenge', 'capabilities', 'challenge', ...(mode === 'valid' ? ['sealed'] : [])])
      expect(received).toHaveBeenCalledTimes(mode === 'valid' ? 1 : 0)
    }
  })

  it('does not open Sesame for passive reports or retry a refusal after a sealed write', async () => {
    const { keys, exchange } = await profile()
    for (const passive of [true, false]) {
      const raw = transport()
      const sent: string[] = []
      raw.postMessage.mockImplementation((message) => {
        sent.push(message.body?.type ?? message.type)
        if (message.type === 'capabilities') raw.reply({ ...message, installed: true, desktopAvailable: true, locked: true })
        else if (!passive && message.body?.type === 'challenge') void exchange(message.body).then(raw.reply)
        else raw.reply({ version: 10, result: 'refused', value: '' })
      })
      const browser = { runtime: { connectNative: () => pairedPort(raw.port, async () => keys) } } as unknown as Browser
      const result = passive
        ? await requestPending(browser, save.origin, 'fictional-handle-for-examples-only-AAAAAAAA', 'filled')
        : await requestSave(browser, save.origin, { password: save.password, kind: 'new' })
      expect(result).toMatchObject({ ok: false, code: passive ? 'vault-locked' : 'write-unconfirmed' })
      expect(sent).toEqual(passive ? ['challenge', 'capabilities'] : ['challenge', 'sealed'])
    }
  })

  it('cancels while loading the profile without sending anything', async () => {
    const { keys } = await profile()
    const raw = transport()
    const port = pairedPort(raw.port, async () => keys)
    port.postMessage(save)
    port.disconnect()
    await Promise.resolve()
    expect(raw.postMessage).not.toHaveBeenCalled()
  })

  it('ignores a valid challenge delivered after the caller cancelled', async () => {
    const { keys, exchange } = await profile()
    const raw = transport()
    const port = pairedPort(raw.port, async () => keys)
    port.postMessage(save)
    await vi.waitFor(() => expect(raw.postMessage).toHaveBeenCalledOnce())
    const answer = await exchange(raw.postMessage.mock.calls[0]![0].body)
    port.disconnect()
    raw.reply(answer)
    await Promise.resolve()
    expect(raw.postMessage).toHaveBeenCalledOnce()
  })

  it('never sends a second frame after an old, forged, oversized or malformed reply', async () => {
    const { keys, exchange } = await profile()
    const previous = await exchange({ type: 'challenge', client: 'different' })
    for (const response of [previous, { version: 9, type: 'capabilities' }, { ...previous, other: 1 },
      { ...previous, value: '=' }, { ...previous, value: 'A'.repeat(22001) }, { ...previous, value: encode(new Uint8Array(64)) }]) {
      const send = vi.fn(async () => response)
      await expect(pairedExchange(keys, save, send)).rejects.toThrow()
      expect(send).toHaveBeenCalledOnce()
      expect(JSON.stringify(send.mock.calls)).not.toContain('fictional')
    }
    const send = vi.fn(exchange)
    await expect(pairedExchange(keys, 'a'.repeat(16384), send)).rejects.toThrow('too large')
    expect(send).toHaveBeenCalledOnce()
  })

  it('rejects swapped profiles, replay, reflection and altered replies', async () => {
    const { keys, exchange } = await profile()
    const other = await profile()
    await expect(pairedExchange(keys, save, other.exchange)).rejects.toThrow('Invalid challenge')
    let previous = ''
    await expect(pairedExchange(keys, save, async (body) => {
      const answer = await exchange(body)
      if (body.type === 'sealed') previous = answer.value
      return answer
    })).resolves.toEqual({ saved: true })
    for (const mode of ['replay', 'reflection', 'tamper']) {
      await expect(pairedExchange(keys, save, async (body) => {
        const answer = await exchange(body)
        if (body.type !== 'sealed') return answer
        const changed = Buffer.from(answer.value, 'base64url')
        changed[0] ^= 1
        return { ...answer, value: mode === 'replay' ? previous : mode === 'reflection' ? body.ciphertext : encode(changed) }
      })).rejects.toThrow()
    }
  })

  it('refuses an incorrect desktop pairing proof and a second use of the offer', async () => {
    const peer = await crypto.subtle.generateKey('X25519', false, ['deriveBits']) as CryptoKeyPair
    const value = encode(await crypto.subtle.exportKey('raw', peer.publicKey))
    const offer = await beginPairing(async ({ type }) => ({ version: 10, result: type === 'offer' ? 'offer' : 'paired', value }))
    expect(offer.code).toMatch(/^[A-F0-9]{4}( [A-F0-9]{4}){2}$/)
    await expect(offer.finish()).rejects.toThrow('Incorrect pairing proof')
    await expect(offer.finish()).rejects.toThrow('Pair again')
  })
})
