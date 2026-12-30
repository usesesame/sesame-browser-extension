import { pairTestHost } from './paired-host'
import { findChromiumExecutable } from '../support/chromium-executable'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import http from 'node:http'
import https from 'node:https'
import { execFileSync } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { chromium, type BrowserContext, type Page, type Worker } from 'playwright-core'
import vectors from '../../contracts/browser/v11/vectors.json'

const builtExtension = resolve(import.meta.dirname, '..', '..', 'dist', 'integration')
const answers = Object.fromEntries(['passkey created', 'passkey used'].map((name) => {
  const { type, passkey } = vectors.responseCases.find((testCase) => testCase.name === name)!.message
  return [name, { type, passkey: passkey! }]
}))
const created = answers['passkey created'].passkey
const used = answers['passkey used'].passkey

type HostWorker = typeof globalThis & {
  passkeyHost: { replies: Record<string, unknown>; requests: Record<string, unknown>[]; closed: number }
}
type PasskeyPage = typeof globalThis & {
  creation: (changes?: object) => CredentialCreationOptions
  outcome?: string
  request?: AbortController
}

const pageScript = `
const challenge = new Uint8Array(32).fill(7)
function creation(changes = {}) {
  return { publicKey: {
    rp: { name: 'Harbor' },
    user: { id: new Uint8Array(16).fill(9), name: 'casey@example.test', displayName: 'Casey Fictional' },
    challenge,
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    ...changes,
  } }
}
if (location.pathname === '/on-load') {
  navigator.credentials.get({ publicKey: { challenge } }).then(() => { outcome = 'signed in' }, (error) => { outcome = error.name })
}`

let context!: BrowserContext
let worker!: Worker
let page!: Page
let server!: http.Server
let origin = ''
let profile = ''

async function openPage(path = '/'): Promise<Page> {
  const opened = await context.newPage()
  const devtools = await context.newCDPSession(opened)
  await devtools.send('WebAuthn.enable')
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
  })
  await opened.goto(`${origin}${path}`)
  return opened
}

async function turnPasskeys(on: boolean) {
  await worker.evaluate(async (enabled) => {
    await chrome.storage.local.set({ inlineSettingsV1: { version: 2, pausedOrigins: [], passkeysEnabled: enabled } })
    for (let attempt = 0; attempt < 50; attempt++) {
      const scripts = await chrome.scripting.getRegisteredContentScripts()
      if (scripts.some(({ id }) => id === 'sesame-passkeys-page') === enabled) return
      await new Promise((done) => setTimeout(done, 100))
    }
    throw new Error('the passkey scripts did not change')
  }, on)
}

function desktopReplies(replies: Record<string, unknown>) {
  return worker.evaluate((next) => {
    (globalThis as HostWorker).passkeyHost = { replies: next, requests: [], closed: 0 }
  }, replies)
}

function desktopSaw() {
  return worker.evaluate(() => (globalThis as HostWorker).passkeyHost)
}

beforeAll(async () => {
  profile = mkdtempSync(join(tmpdir(), 'sesame-passkeys-'))
  server = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(`<!doctype html><title>Harbor</title><button>Sign in</button><script>${pageScript}</script>`)
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  origin = `http://localhost:${(server.address() as AddressInfo).port}`
  const extensionDir = join(profile, 'extension')
  cpSync(builtExtension, extensionDir, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(extensionDir, 'manifest.json'), 'utf8'))
  manifest.host_permissions.push('https://harbor.example/*')
  writeFileSync(join(extensionDir, 'manifest.json'), JSON.stringify(manifest))
  context = await chromium.launchPersistentContext(join(profile, 'browser'), {
    executablePath: findChromiumExecutable(),
    headless: false,
    args: ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server',
      '--host-resolver-rules=MAP harbor.example 127.0.0.1', `--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  })
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  await desktopReplies({})
  await worker.evaluate(() => {
    const runtime = chrome.runtime as unknown as { connectNative: unknown }
    runtime.connectNative = () => {
      const listeners: Array<(message: unknown) => void> = []
      return {
        postMessage(request: { type: string; version: number; requestId: string }) {
          const { passkeyHost } = globalThis as HostWorker
          passkeyHost.requests.push(request)
          const reply = passkeyHost.replies[request.type]
          if (reply) listeners.forEach((listener) => listener({ version: request.version, requestId: request.requestId, ...reply }))
        },
        disconnect() { (globalThis as HostWorker).passkeyHost.closed += 1 },
        onMessage: { addListener: (listener: (message: unknown) => void) => listeners.push(listener), removeListener() {} },
        onDisconnect: { addListener() {}, removeListener() {} },
      }
    }
  })
  await pairTestHost(worker)
  await turnPasskeys(true)
  page = await openPage()
}, 60000)

afterAll(async () => {
  await context?.close()
  server?.close()
  if (profile) rmSync(profile, { recursive: true, force: true })
})

beforeEach(async () => {
  await page.bringToFront()
})

describe('passkeys on a page', () => {
  it('hands the page a new Sesame passkey that looks like one from the browser', async () => {
    await desktopReplies({ 'passkey-create': answers['passkey created'] })
    const result = await page.evaluate(async () => {
      const credential = await navigator.credentials.create((globalThis as PasskeyPage).creation({ extensions: { credProps: true } })) as PublicKeyCredential
      const response = credential.response as AuthenticatorAttestationResponse
      return {
        kinds: [credential instanceof PublicKeyCredential, response instanceof AuthenticatorAttestationResponse],
        id: credential.id,
        rawLength: credential.rawId.byteLength,
        algorithm: response.getPublicKeyAlgorithm(),
        lengths: [response.getPublicKey()!.byteLength, response.getAuthenticatorData().byteLength],
        extensions: credential.getClientExtensionResults(),
        json: JSON.parse(JSON.stringify(credential)),
      }
    })
    expect(result).toMatchObject({
      kinds: [true, true],
      id: created.credentialId,
      rawLength: 32,
      algorithm: -7,
      lengths: [91, 164],
      extensions: { credProps: { rk: true } },
      json: {
        id: created.credentialId,
        type: 'public-key',
        response: { clientDataJSON: created.clientData, attestationObject: created.attestation, transports: ['internal'] },
      },
    })
    const { requests } = await desktopSaw()
    expect(requests).toEqual([expect.objectContaining({
      version: 11,
      type: 'passkey-create',
      origin,
      passkey: {
        rpId: 'localhost', challenge: 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc', verify: true, credentials: [],
        userHandle: 'CQkJCQkJCQkJCQkJCQkJCQ', username: 'casey@example.test', displayName: 'Casey Fictional',
      },
    })])
  })

  it('signs in with a Sesame passkey', async () => {
    await desktopReplies({ 'passkey-use': answers['passkey used'] })
    const result = await page.evaluate(async () => {
      const credential = await navigator.credentials.get({
        publicKey: { challenge: new Uint8Array(32), userVerification: 'discouraged', allowCredentials: [{ type: 'public-key', id: new Uint8Array(16) }] },
      }) as PublicKeyCredential
      const response = credential.response as AuthenticatorAssertionResponse
      return {
        kinds: [credential instanceof PublicKeyCredential, response instanceof AuthenticatorAssertionResponse],
        userHandle: response.userHandle!.byteLength,
        json: JSON.parse(JSON.stringify(credential)),
      }
    })
    expect(result).toMatchObject({
      kinds: [true, true],
      userHandle: 16,
      json: { id: used.credentialId, response: { signature: used.signature, authenticatorData: used.authenticatorData } },
    })
    const { requests } = await desktopSaw()
    expect(requests[0].passkey).toEqual({ rpId: 'localhost', challenge: 'A'.repeat(43), verify: false, credentials: ['A'.repeat(22)] })
  })

  it('lets the browser create the passkey the page asked for when Sesame does not', async () => {
    await desktopReplies({ 'passkey-create': { type: 'passkey-unavailable', reason: 'approvalDeclined' } })
    const client = await page.evaluate(async () => {
      const credential = await navigator.credentials.create((globalThis as PasskeyPage).creation()) as PublicKeyCredential
      return JSON.parse(new TextDecoder().decode(credential.response.clientDataJSON))
    })
    expect(client).toMatchObject({ challenge: 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc', origin })
    expect((await desktopSaw()).requests).toHaveLength(1)
  })

  it.each([
    ['a key Sesame cannot make', { pubKeyCredParams: [{ type: 'public-key', alg: -257 }] }],
    ['a separate security key', { authenticatorSelection: { authenticatorAttachment: 'cross-platform' } }],
    ['a security key the site prefers', { hints: ['security-key'] }],
    ['storage Sesame does not have', { extensions: { largeBlob: { support: 'required' } } }],
  ])('leaves %s to the browser', async (_name, changes) => {
    await desktopReplies({ 'passkey-create': answers['passkey created'] })
    const result = await page.evaluate(async (wanted) => {
      const options = (globalThis as PasskeyPage).creation({ ...wanted, timeout: 500 })
      return navigator.credentials.create({ ...options, signal: AbortSignal.timeout(1000) }).then((credential) => credential!.id, (error) => error.name)
    }, changes)
    expect(result).not.toBe(created.credentialId)
    expect((await desktopSaw()).requests).toHaveLength(0)
  })

  it('leaves passkeys in the username field to the browser', async () => {
    await desktopReplies({ 'passkey-use': answers['passkey used'] })
    await page.evaluate(() => navigator.credentials.get({
      publicKey: { challenge: new Uint8Array(32) }, mediation: 'conditional', signal: AbortSignal.timeout(500),
    }).catch(() => undefined))
    expect((await desktopSaw()).requests).toHaveLength(0)
  })

  it('asks Sesame only after a click or a key press', async () => {
    await desktopReplies({ 'passkey-use': answers['passkey used'] })
    const loaded = await openPage('/on-load')
    try {
      await expect.poll(() => loaded.evaluate(() => (globalThis as PasskeyPage).outcome), { timeout: 5000 }).toBe('NotAllowedError')
      expect((await desktopSaw()).requests).toHaveLength(0)
    } finally {
      await loaded.close()
    }
  })

  it('gives a page that cancels its own reason and closes the desktop request', async () => {
    await desktopReplies({})
    const started = page.evaluate(() => {
      const target = globalThis as PasskeyPage
      target.request = new AbortController()
      return navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32) }, signal: target.request.signal })
        .then(() => 'signed in', (reason) => reason)
    })
    await expect.poll(async () => (await desktopSaw()).requests.length).toBe(1)
    const { closed } = await desktopSaw()
    await page.evaluate(() => (globalThis as PasskeyPage).request!.abort('changed my mind'))
    expect(await started).toBe('changed my mind')
    await expect.poll(async () => (await desktopSaw()).closed).toBe(closed + 1)
  })

  it('leaves a second request to the browser while the first is open', async () => {
    await desktopReplies({})
    const first = page.evaluate(() => {
      const target = globalThis as PasskeyPage
      target.request = new AbortController()
      return navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32) }, signal: target.request.signal })
        .catch(() => 'cancelled')
    })
    await expect.poll(async () => (await desktopSaw()).requests.length).toBe(1)
    const second = await page.evaluate(async () =>
      (await navigator.credentials.create((globalThis as PasskeyPage).creation()))!.id)
    expect(second).not.toBe(created.credentialId)
    expect((await desktopSaw()).requests).toHaveLength(1)
    await page.evaluate(() => (globalThis as PasskeyPage).request!.abort())
    expect(await first).toBe('cancelled')
  })

  it('leaves a page that rewrote itself to the browser', async () => {
    const rewritten = await openPage()
    try {
      await desktopReplies({ 'passkey-create': answers['passkey created'] })
      await rewritten.evaluate((script) => {
        document.open()
        document.write(`<!doctype html><button>Sign in</button><script>${script}</script>`)
        document.close()
      }, pageScript.replace('const challenge', 'var challenge'))
      const id = await rewritten.evaluate(() => Promise.race([
        navigator.credentials.create((globalThis as PasskeyPage).creation()).then((credential) => credential!.id),
        new Promise((done) => setTimeout(() => done('no answer'), 5000)),
      ]))
      expect(id).not.toBe('no answer')
      expect(id).not.toBe(created.credentialId)
      expect((await desktopSaw()).requests).toHaveLength(0)
    } finally {
      await rewritten.close()
    }
  })

  it('never answers a page whose certificate the browser does not trust', async () => {
    const files = ['key.pem', 'cert.pem'].map((name) => join(profile, name))
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=harbor.example',
      '-keyout', files[0], '-out', files[1]], { stdio: 'ignore' })
    const [key, cert] = files.map((file) => readFileSync(file))
    let served = false
    const impostor = https.createServer({ key, cert }, (_request, response) => {
      served = true
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end(`<!doctype html><title>Impostor</title><script>${pageScript}</script>`)
    })
    await new Promise<void>((ready) => impostor.listen(0, '127.0.0.1', ready))
    const opened = await context.newPage()
    try {
      await desktopReplies({ 'passkey-create': answers['passkey created'] })
      await opened.goto(`https://harbor.example:${(impostor.address() as AddressInfo).port}`).catch(() => undefined)
      await expect.poll(async () => {
        await opened.keyboard.type('thisisunsafe')
        return served
      }, { interval: 300, timeout: 10_000 }).toBe(true)
      await opened.waitForFunction(() => 'creation' in globalThis && !navigator.credentials.create.toString().includes('[native code]'))
      const outcome = await opened.evaluate(() => navigator.credentials.create((globalThis as PasskeyPage).creation())
        .then((credential) => credential!.id, (error) => error.message))
      expect(outcome).toContain('certificate')
      expect((await desktopSaw()).requests).toHaveLength(0)
    } finally {
      await opened.close()
      impostor.close()
    }
  }, 20_000)

  it('is gone once passkeys are turned off, also on a page that is still open', async () => {
    await desktopReplies({ 'passkey-create': answers['passkey created'] })
    await turnPasskeys(false)
    const create = () => page.evaluate(async () =>
      (await navigator.credentials.create((globalThis as PasskeyPage).creation()))!.id)
    expect(await create()).not.toBe(created.credentialId)
    await page.reload()
    expect(await page.evaluate(() => navigator.credentials.create.toString())).toContain('[native code]')
    expect((await desktopSaw()).requests).toHaveLength(0)
  })
})
