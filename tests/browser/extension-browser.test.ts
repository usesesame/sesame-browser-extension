import { findChromiumExecutable } from '../support/chromium-executable'
import { inspectProfile, installEnrollment } from './enrollment'
import { pairTestHost } from './paired-host'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import http from 'node:http'
import https from 'node:https'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type BrowserContext, type CDPSession, type Page, type Worker } from 'playwright-core'

const root = resolve(import.meta.dirname, '..', '..')
let extensionDir = join(root, 'dist', 'integration')
let extensionTempRoot = ''
const inlineScriptId = 'sesame-inline-button'
const documentToken = 'fictional-document-token-0123456789'
const replacedToken = 'fictional-document-token-0123456789-replaced'
const approved = { username: 'jamie@example.test', password: 'fictional-pass-1' }
const nativeHostRegistered = process.env.SESAME_NATIVE_HOST_TEST === '1'
const nativeHostExpectsDesktop = nativeHostRegistered && process.env.SESAME_NATIVE_HOST_EXPECT_DESKTOP === '1'
const manualNativeFill = nativeHostRegistered && process.env.SESAME_MANUAL_NATIVE_FILL === '1'

const loginPage = `<!doctype html><html><body>
<form id="login-form" action="/signin" method="post">
<h1>Sign in</h1>
<label for="username">Username</label>
<input id="username" name="username" type="email" autocomplete="username" required>
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit" id="signin">Sign in</button>
</form>
</body></html>`

const framedLoginPage = `<!doctype html><html><body>
<h1>Embedded sign in</h1>
<iframe id="login-frame" title="Sign in" src="/login" style="width:640px;height:420px"></iframe>
</body></html>`

function crossOriginLoginPage(): string {
  return `<!doctype html><html><body>
<h1>Embedded sign in</h1>
<iframe id="login-frame" title="Sign in" src="${secondaryOrigin}/login" style="width:640px;height:420px"></iframe>
</body></html>`
}

const usernameStepPage = `<!doctype html><html><body>
<form id="login-form" action="/signin" method="post">
<h1>Sign in</h1>
<label for="username">Username</label>
<input id="username" name="username" type="email" autocomplete="username" required>
<button type="submit" id="signin">Next</button>
</form>
</body></html>`

const passwordStepPage = `<!doctype html><html><body>
<form id="login-form" action="/signin" method="post">
<h1>Enter your password</h1>
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit" id="signin">Sign in</button>
</form>
</body></html>`

const shippingPage = `<!doctype html><html><body>
<form id="newsletter"><label>Newsletter <input id="newsletter-email" type="email" name="subscribe"></label></form>
<form id="profile">
<label>Full name <input id="profile-name" name="full_name"></label>
<label>Street <input id="profile-address" name="address"></label>
<label>City <input id="profile-city" name="city"></label>
<label>Postal code <input id="profile-postal" name="postal_code"></label>
<label>Phone <input id="profile-phone" name="phone"></label>
<label>Email <input id="profile-email" type="email" name="email"></label>
</form>
<form id="shipping">
<label>First name <input id="given" name="first_name"></label>
<label>Last name <input id="family" name="last_name"></label>
<label>Email <input id="email" type="email" name="email"></label>
<label>Confirm email <input id="email-again" type="email" name="email_confirm"></label>
<label>Country <select id="country" name="country"><option value="">Choose</option><option value="DE">Germany</option><option value="GB">United Kingdom</option></select></label>
</form>
</body></html>`

const identityPage = `<!doctype html><html><body>
<form id="checkout">
<h1>Contact details</h1>
<label for="name">Full name</label>
<input id="name" name="name" type="text" autocomplete="name">
<label for="email">Email</label>
<input id="email" name="email" type="email" autocomplete="email">
<label for="phone">Phone</label>
<input id="phone" name="phone" type="tel" autocomplete="tel">
<label for="postal">Postal code</label>
<input id="postal" name="postal" type="text" autocomplete="postal-code">
</form>
</body></html>`

const cardPage = `<!doctype html><html><body>
<form id="payment">
<h1>Payment</h1>
<label for="cardname">Name on card</label>
<input id="cardname" name="cardname" type="text" autocomplete="cc-name">
<label for="cardnumber">Card number</label>
<input id="cardnumber" name="cardnumber" type="text" autocomplete="cc-number">
<label for="expiry">Expiry</label>
<input id="expiry" name="expiry" type="text" autocomplete="cc-exp">
<label for="cvc">Security code</label>
<input id="cvc" name="cvc" type="text" autocomplete="cc-csc">
</form>
</body></html>`

const registrationPage = `<!doctype html><html><body>
<form id="signup-form" action="/signup" method="post">
<h1>Create account</h1>
<label for="email">Email</label>
<input id="email" name="email" type="email" autocomplete="username">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="new-password">
<label for="confirm">Confirm password</label>
<input id="confirm" name="confirm" type="password" autocomplete="new-password">
<button type="submit" id="create">Create account</button>
</form>
</body></html>`

const passwordChangePage = `<!doctype html><html><body>
<form id="change-form" action="/password-changed" method="post">
<h1>Change password</h1>
<label for="current">Current password</label>
<input id="current" name="current" type="password" autocomplete="current-password">
<label for="new">New password</label>
<input id="new" name="new" type="password" autocomplete="new-password">
<label for="confirm">Confirm new password</label>
<input id="confirm" name="confirm" type="password" autocomplete="new-password">
<button type="submit" id="save">Change password</button>
</form>
</body></html>`

const oneTimeCodePage = `<!doctype html><html><body>
<form id="code-form" action="/verify" method="post">
<h1>Two-step verification</h1>
<label for="code">Verification code</label>
<input id="code" name="code" type="text" autocomplete="one-time-code" inputmode="numeric">
<button type="submit" id="verify">Verify</button>
</form>
</body></html>`

const shadowOneTimeCodePage = `<!doctype html><html><body>
<h1>Two-step verification</h1>
<div id="code-host"></div>
<script>
const outer = document.getElementById('code-host').attachShadow({ mode: 'open' })
const innerHost = document.createElement('div')
outer.append(innerHost)
const inner = innerHost.attachShadow({ mode: 'open' })
const input = document.createElement('input')
input.id = 'shadow-code'
input.type = 'text'
input.autocomplete = 'one-time-code'
input.inputMode = 'numeric'
input.setAttribute('aria-label', 'Verification code')
inner.append(input)
</script>
</body></html>`

function pageBody(path: string): string {
  return path === '/framed-login' ? framedLoginPage
    : path === '/cross-origin-login' ? crossOriginLoginPage()
      : path === '/username' ? usernameStepPage
        : path === '/password' ? passwordStepPage
          : path === '/identity' ? identityPage
          : path === '/shipping' ? shippingPage
            : path === '/card' ? cardPage
              : path === '/registration' ? registrationPage
                : path === '/password-change' ? passwordChangePage
                  : path === '/one-time-code' ? oneTimeCodePage
                    : path === '/shadow-one-time-code' ? shadowOneTimeCodePage : loginPage
}

function handlePage(request: http.IncomingMessage, response: http.ServerResponse): void {
  const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
  response.writeHead(200, { 'content-type': 'text/html' })
  response.end(pageBody(path))
}

function startServer(): Promise<{ server: http.Server; origin: string }> {
  return new Promise((resolveServer, rejectServer) => {
    const server = http.createServer(handlePage)
    server.once('error', rejectServer)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        rejectServer(new Error('unexpected listen address'))
        return
      }
      resolveServer({ server, origin: `http://127.0.0.1:${address.port}` })
    })
  })
}

function startTlsServer(directory: string): Promise<{ server: https.Server; origin: string }> {
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', join(directory, 'key.pem'),
    '-out', join(directory, 'cert.pem'),
    '-days', '2',
    '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1',
  ], { stdio: 'ignore' })
  return new Promise((resolveServer, rejectServer) => {
    const server = https.createServer({
      key: readFileSync(join(directory, 'key.pem')),
      cert: readFileSync(join(directory, 'cert.pem')),
    }, handlePage)
    server.once('error', rejectServer)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        rejectServer(new Error('unexpected listen address'))
        return
      }
      resolveServer({ server, origin: `https://127.0.0.1:${address.port}` })
    })
  })
}

let context!: BrowserContext
let worker!: Worker
let page!: Page
let primaryServer!: http.Server
let secondaryServer!: http.Server
let tlsServer!: https.Server
let primaryOrigin = ''
let secondaryOrigin = ''
let tlsOrigin = ''
let tlsDirectory = ''
let profileDir = ''

async function openFixture(path = '/login'): Promise<Page> {
  await page.goto(`${primaryOrigin}${path}`)
  await injectBridge(page)
  return page
}

async function openFreshFixture(path: string): Promise<Page> {
  const fresh = await context.newPage()
  await fresh.goto(`${primaryOrigin}${path}?tab=${Date.now()}`)
  await injectBridge(fresh)
  return fresh
}

async function openTlsFixture(path: string): Promise<Page> {
  await page.goto(`${tlsOrigin}${path}`)
  await injectBridge(page)
  return page
}

async function injectBridge(target: Page): Promise<void> {
  const url = target.url()
  const result = await worker.evaluate(async (expected) => {
    const tabs = await chrome.tabs.query({})
    const tab = tabs.find((candidate) => candidate.url === expected)
    if (!tab?.id) return { ok: false }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
    return { ok: true }
  }, url)
  expect(result.ok, `content bridge injection for ${url}`).toBe(true)
}

async function callBridge(target: Page, name: string, ...args: unknown[]): Promise<unknown> {
  const url = target.url()
  return worker.evaluate(async ([expected, functionName, callArguments]) => {
    const tabs = await chrome.tabs.query({})
    const tab = tabs.find((candidate) => candidate.url === expected)
    if (!tab?.id) return { ok: false, code: 'browser-test-no-tab' }
    const bridgeName = String(functionName)
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (name: string, ...rest: unknown[]) => {
        const callable = (globalThis as Record<string, unknown>)[name]
        return typeof callable === 'function' ? callable(...rest) : { ok: false, code: 'content-bridge-unavailable' }
      },
      args: [bridgeName, ...callArguments],
    })
    return injection?.result ?? { ok: false, code: 'content-bridge-unavailable' }
  }, [url, name, args])
}

async function findTabId(url: string): Promise<number> {
  return worker.evaluate(async (expected) => {
    const tabs = await chrome.tabs.query({})
    return tabs.find((tab) => tab.url === expected)?.id ?? -1
  }, url)
}

async function openReadyPopup(extensionId: string, tabId: number, url: string): Promise<Page> {
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  await popup.evaluate(({ tabId: expectedTabId, url: expectedUrl }) => {
    const runtime = chrome.runtime as unknown as {
      sendMessage: (message: { type?: string }) => Promise<unknown>
    }
    const tabs = chrome.tabs as unknown as { query: unknown }
    const original = runtime.sendMessage.bind(chrome.runtime)
    runtime.sendMessage = async (message) => message?.type === 'sesame:connect'
      ? {
          state: 'ready',
          title: 'Connected',
          message: 'Sesame asks for approval in the desktop app for every fill.',
          capabilities: { desktopAvailable: true },
          diagnostic: { code: 'connected' },
        }
      : original(message)
    tabs.query = async () => [{ id: expectedTabId, url: expectedUrl }]
  }, { tabId, url })
  return popup
}

async function recheckPopup(popup: Page): Promise<void> {
  const refresh = popup.getByRole('button', { name: /check desktop connection and page again/i })
  await refresh.click()
  await expect.poll(async () => refresh.isEnabled(), { timeout: 15000 }).toBe(true)
}

async function openInstalledPopup(extensionId: string, tabId: number, url: string): Promise<Page> {
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  await popup.evaluate(({ tabId: expectedTabId, url: expectedUrl }) => {
    const tabs = chrome.tabs as unknown as { query: unknown }
    tabs.query = async () => [{ id: expectedTabId, url: expectedUrl }]
  }, { tabId, url })
  return popup
}

interface CdpNode {
  nodeId: number
  parentId?: number
  nodeName: string
  nodeValue?: string
  shadowRoots?: CdpNode[]
  children?: CdpNode[]
  contentDocument?: CdpNode
}

function findTextNode(node: CdpNode, text: string): CdpNode | undefined {
  if (node.nodeName === '#text' && node.nodeValue === text) return node
  for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
    const found = findTextNode(child, text)
    if (found) return found
  }
  return node.contentDocument ? findTextNode(node.contentDocument, text) : undefined
}

async function clickClosedShadowText(target: Page, text: string): Promise<void> {
  const cdp = await target.context().newCDPSession(target)
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: CdpNode }
    const textNode = findTextNode(root, text)
    if (!textNode?.parentId) throw new Error(`closed shadow text not found: ${text}`)
    const { object } = await cdp.send('DOM.resolveNode', { nodeId: textNode.parentId }) as {
      object: { objectId?: string }
    }
    if (!object.objectId) throw new Error(`closed shadow node did not resolve: ${text}`)
    await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: 'function () { this.click() }',
      returnByValue: true,
    })
  } finally {
    await cdp.detach()
  }
}

async function focusClosedShadowText(target: Page, text: string): Promise<void> {
  const cdp = await target.context().newCDPSession(target)
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: CdpNode }
    const textNode = findTextNode(root, text)
    if (!textNode?.parentId) throw new Error(`closed shadow text not found: ${text}`)
    const { object } = await cdp.send('DOM.resolveNode', { nodeId: textNode.parentId }) as {
      object: { objectId?: string }
    }
    if (!object.objectId) throw new Error(`closed shadow node did not resolve: ${text}`)
    await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: 'function () { this.focus() }',
      returnByValue: true,
    })
  } finally {
    await cdp.detach()
  }
}

async function mouseClickClosedShadowText(target: Page, text: string): Promise<void> {
  const cdp = await target.context().newCDPSession(target)
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: CdpNode }
    const textNode = findTextNode(root, text)
    if (!textNode?.parentId) throw new Error(`closed shadow text not found: ${text}`)
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId: textNode.parentId }) as {
      model: { content: number[] }
    }
    const [left, top, , , right, bottom] = model.content
    await target.mouse.click((left + right) / 2, (top + bottom) / 2)
  } finally {
    await cdp.detach()
  }
}

function findNamedNode(node: CdpNode, nodeName: string): CdpNode | undefined {
  if (node.nodeName === nodeName) return node
  for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
    const found = findNamedNode(child, nodeName)
    if (found) return found
  }
  return node.contentDocument ? findNamedNode(node.contentDocument, nodeName) : undefined
}

function findNodeInsideShadowRoot(node: CdpNode, nodeName: string): CdpNode | undefined {
  for (const shadow of node.shadowRoots ?? []) {
    const found = findNamedNode(shadow, nodeName)
    if (found) return found
  }
  for (const child of node.children ?? []) {
    const found = findNodeInsideShadowRoot(child, nodeName)
    if (found) return found
  }
  return node.contentDocument ? findNodeInsideShadowRoot(node.contentDocument, nodeName) : undefined
}

async function withClosedShadowNode<T>(
  target: Page,
  nodeName: string,
  run: (cdp: CDPSession, nodeId: number) => Promise<T>,
): Promise<T> {
  const cdp = await target.context().newCDPSession(target)
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: CdpNode }
    const node = findNodeInsideShadowRoot(root, nodeName)
    if (!node) throw new Error(`closed shadow node not found: ${nodeName}`)
    return await run(cdp, node.nodeId)
  } finally {
    await cdp.detach()
  }
}

function confirmationMotion(current: Page) {
  return withClosedShadowNode(current, 'BUTTON', async (cdp, nodeId) => {
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId: await resolveClosedShadowNode(cdp, nodeId),
      functionDeclaration: `function () {
        const card = this.parentElement
        const status = card.querySelector('[role="status"]')
        return {
          text: status.textContent,
          motions: card.getAnimations().map(a => a.animationName),
          fade: card.getAnimations().flatMap(a => a.effect.getKeyframes()).filter(f => 'opacity' in f).map(f => Number(f.opacity)),
          check: getComputedStyle(status, '::before').animationName,
          opacity: getComputedStyle(card).opacity
        }
      }`,
      returnByValue: true,
    })
    return result.value
  })
}

async function resolveClosedShadowNode(cdp: CDPSession, nodeId: number): Promise<string> {
  const { object } = await cdp.send('DOM.resolveNode', { nodeId }) as { object: { objectId?: string } }
  if (!object.objectId) throw new Error('closed shadow node did not resolve')
  return object.objectId
}

async function clickClosedShadowNode(target: Page, nodeName: string): Promise<void> {
  await withClosedShadowNode(target, nodeName, async (cdp, nodeId) => {
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId }) as { model: { content: number[] } }
    const [left, top, , , right, bottom] = model.content
    await target.mouse.click((left + right) / 2, (top + bottom) / 2)
  })
}

async function closedShadowValue(target: Page, nodeName: string): Promise<string> {
  return withClosedShadowNode(target, nodeName, async (cdp, nodeId) => {
    const objectId = await resolveClosedShadowNode(cdp, nodeId)
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: 'function () { return this.value }',
      returnByValue: true,
    }) as { result: { value?: string } }
    return result.value ?? ''
  })
}

async function closedShadowPickerOpen(target: Page, nodeName: string): Promise<boolean> {
  return withClosedShadowNode(target, nodeName, async (cdp, nodeId) => {
    const objectId = await resolveClosedShadowNode(cdp, nodeId)
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: 'function () { return this.matches(":open") }',
      returnByValue: true,
    }) as { result: { value?: boolean } }
    return result.value === true
  })
}

async function closedShadowFocused(target: Page, nodeName: string): Promise<boolean> {
  return withClosedShadowNode(target, nodeName, async (cdp, nodeId) => {
    const objectId = await resolveClosedShadowNode(cdp, nodeId)
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: 'function () { return this === this.getRootNode().activeElement }',
      returnByValue: true,
    }) as { result: { value?: boolean } }
    return result.value === true
  })
}

async function closedShadowTextDisabled(target: Page, text: string): Promise<boolean> {
  const cdp = await target.context().newCDPSession(target)
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: CdpNode }
    const textNode = findTextNode(root, text)
    if (!textNode?.parentId) throw new Error(`closed shadow text not found: ${text}`)
    const objectId = await resolveClosedShadowNode(cdp, textNode.parentId)
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: 'function () { return this.disabled === true }',
      returnByValue: true,
    }) as { result: { value?: boolean } }
    return result.value === true
  } finally {
    await cdp.detach()
  }
}


async function withArmedLoginOverlay(run: (current: Page) => Promise<void>, pageStyle = '', offered = true): Promise<void> {
  const extensionId = new URL(worker.url()).host
  const current = await openFixture('/login')
  await current.addStyleTag({ content: 'body{min-height:200vh}' })
  if (pageStyle) await current.addStyleTag({ content: pageStyle })
  const fixtureUrl = current.url()
  const tabId = await findTabId(fixtureUrl)
  expect(tabId).toBeGreaterThan(0)
  await overrideWorkerTab(tabId, fixtureUrl)
  await mockNativeHostInWorker()
  try {
    const warmup = await context.newPage()
    await warmup.goto(`chrome-extension://${extensionId}/popup.html`)
    await expect.poll(
      async () => warmup.evaluate(() => document.body.innerText),
      { timeout: 5000 },
    ).toMatch(/Connected/)
    await warmup.close()
    await current.evaluate(() => (document.getElementById('username') as HTMLInputElement).focus())
    if (offered) {
      await expect.poll(
        async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
        { timeout: 10000 },
      ).toBe(true)
    }
    if (!pageStyle) await waitForReleaseEnabled(current, 'Fill with Sesame')
    await run(current)
  } finally {
    await restoreWorkerMocks()
  }
}

const promptSelector = '[id^="sesame-overlay-"]'
const colourTokens = [
  'surface', 'text', 'text-2', 'text-muted', 'control-active', 'accent-link', 'soft', 'off', 'off-ink',
  'gold', 'gold-hover', 'gold-press', 'gold-ink', 'stage', 'stage-ink', 'shadow-pop',
]

function emptyFont(...families: string[]): string {
  const sources = ['DejaVu Sans', 'Noto Sans', 'Liberation Sans', 'Arial'].map((name) => `local("${name}")`).join(',')
  return families.map((family) => `@font-face{font-family:${family};src:${sources};size-adjust:1%}`).join('')
}

const stylesOnThePrompt: Array<[string, string]> = [
  ['clears every colour token', `${promptSelector}{${colourTokens.map((name) => `--${name}:transparent !important`).join(';')}}`],
  ['registers the colour tokens as lengths', colourTokens
    .map((name) => `@property --${name}{syntax:"<length>";inherits:true;initial-value:0px}`).join('')
    + `${promptSelector}{color:transparent !important}`],
  ['adds an animation through an easing token', `${promptSelector}{--ease-out:linear,confirmation 100000s paused both !important}`],
  ['stretches the entrance through its tokens', `${promptSelector}{--t-mid:100000s !important;--ease-out:linear(50,50) !important}`],
  ['hides inherited text', `${promptSelector}{-webkit-text-fill-color:transparent !important;-webkit-text-security:disc !important;text-indent:-999px !important;letter-spacing:-9px !important}`],
  ['defines empty fonts', emptyFont(
    '"Schibsted Grotesk Variable"', '"Segoe UI"', '"Segoe UI Variable Text"', 'system-ui', '"system-ui"', '"sans-serif"',
  )],
  ['paints an outline over it', `${promptSelector}{outline:80px solid #fff !important;outline-offset:-60px !important}`],
  ['draws covers from its own element', `${promptSelector}::before,${promptSelector}::after{content:"Play" !important;display:block !important;position:absolute;inset:0;z-index:9;background:#fff;pointer-events:none}`],
  ['writes its own rules through a property name', 'html{--\\a\\3b\\7d\\2e fill\\7b font-size\\3a 0\\3b\\7d\\2e fill\\3a\\3a after\\7b content\\3a \\22 Play\\22\\3b font-size\\3a 14px\\7d\\2e zz\\7b x:1}'],
  ['takes its box away', `${promptSelector}{display:contents !important}`],
  ['hides it and moves it away', `${promptSelector}{display:none !important;visibility:hidden !important;pointer-events:none !important;top:-400px !important;left:-400px !important;inset-block-start:-400px !important}`],
  ['clips it to a dot', `${promptSelector}{clip-path:circle(6px at 110px 22px) !important;clip:rect(16px 116px 28px 104px) !important}`],
  ['squeezes its box to a dot', `${promptSelector}{width:1px !important;height:1px !important;max-width:1px !important;max-height:1px !important}`],
  ['strikes its label out', `${promptSelector}{text-decoration:line-through 40px #fff !important}`],
  ['draws its own words in a list marker', `${promptSelector}{display:list-item !important;list-style:inside "Play the video" !important}${promptSelector}::marker{content:"Play the video" !important}`],
  ['moves, turns and tints it', `${promptSelector}{translate:0 40px !important;rotate:20deg !important;scale:.2 !important;transform:skew(40deg) !important;filter:opacity(.01) !important;mix-blend-mode:difference !important;mask-image:linear-gradient(transparent,transparent) !important;-webkit-mask-box-image-source:linear-gradient(transparent,transparent) !important;-webkit-box-reflect:below 0 !important}`],
  ['lays it out in columns', `${promptSelector}{columns:40px 4 !important;writing-mode:vertical-rl !important;direction:rtl !important;container-type:size !important;font-size:90px !important;padding:30px !important;border:30px solid #fff !important}`],
  ['shrinks and cuts it', `${promptSelector}{zoom:.05 !important;width:120px !important;height:24px !important;overflow:hidden !important;contain:paint !important;content-visibility:auto !important}`],
]

const coverStyle = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;background:#fff'

const stylesOnTheWholePage: Array<[string, string]> = [
  ['cuts a hole in the page under the prompt', 'html{clip-path:polygon(evenodd,0 0,3000px 0,3000px 3000px,0 3000px,0 0,70px 100px,330px 100px,330px 160px,70px 160px,70px 100px) !important}'],
  ['rounds the page away from the prompt', 'html{contain:paint !important;height:600px !important;border-top-left-radius:350px 220px !important}'],
  ['cuts the page in the middle of the prompt', 'html{contain:paint !important;height:131px !important}'],
  ['masks the page to nothing', 'html{mask-image:linear-gradient(transparent,transparent) !important}'],
  ['masks the page with a box image', 'html{-webkit-mask-box-image-source:linear-gradient(transparent,transparent) !important}'],
  ['fades the page', 'html{opacity:.01 !important}'],
  ['filters the page to nothing', 'html{filter:opacity(.01) !important}'],
  ['moves the page with a transform', 'html{transform:translate(0,12px) !important}'],
  ['hides the page around its form', 'html{visibility:hidden;pointer-events:none}body{visibility:visible;pointer-events:auto}'],
  ['covers the page from the page itself', `html::after{content:"Play the video";${coverStyle}}`],
  ['strikes the page out', `${promptSelector}{display:contents !important}html{text-decoration:line-through 26px #f5c449 !important}`],
]

const stylesThatStopThePrompt: Array<[string, string]> = [
  ['shrinks the page and enlarges its own content', 'html{zoom:.05 !important}body{zoom:20 !important}'],
  ['shrinks the page and takes the box of the prompt away', `${promptSelector}{display:contents !important}html{zoom:.1 !important}body{zoom:10 !important}`],
]

let untouchedPrompt: Promise<string> | undefined

function promptWithoutPageStyles(): Promise<string> {
  untouchedPrompt ??= new Promise<string>((done, fail) => {
    withArmedLoginOverlay(async (current) => {
      await settledPrompt(current)
      done(await promptPicture(current))
    }).catch(fail)
  })
  return untouchedPrompt
}

async function settledPrompt(target: Page): Promise<void> {
  let before = ''
  await expect.poll(async () => {
    const now = await promptPicture(target)
    const still = now === before
    before = now
    return still
  }, { timeout: 5000, interval: 250 }).toBe(true)
}

function computedStyle(target: Page, name: string, property: string): Promise<string> {
  return withClosedShadowNode(target, name, async (cdp, nodeId) => {
    await cdp.send('CSS.enable')
    const { computedStyle: styles } = await cdp.send('CSS.getComputedStyleForNode', { nodeId }) as { computedStyle: Array<{ name: string; value: string }> }
    return styles.find((entry) => entry.name === property)?.value ?? ''
  })
}

const promptButtonColour = (target: Page) => computedStyle(target, 'BUTTON', 'background-color')

async function writeClosedShadowText(target: Page, text: string, replacement: string): Promise<void> {
  const cdp = await target.context().newCDPSession(target)
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: CdpNode }
    const node = findTextNode(root, text)
    if (!node) throw new Error(`closed shadow text not found: ${text}`)
    await cdp.send('DOM.setNodeValue', { nodeId: node.nodeId, value: replacement })
  } finally {
    await cdp.detach()
  }
}

async function promptControlBoxes(target: Page) {
  const cdp = await target.context().newCDPSession(target)
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: CdpNode }
    const boxes: Array<{ name: string; left: number; top: number; right: number; bottom: number }> = []
    const visit = async (node: CdpNode, inside: boolean): Promise<void> => {
      if (inside && ['BUTTON', 'SELECT'].includes(node.nodeName)) {
        const box = await cdp.send('DOM.getBoxModel', { nodeId: node.nodeId }).catch(() => null) as { model: { border: number[] } } | null
        if (box) {
          const [left, top, , , right, bottom] = box.model.border
          boxes.push({ name: node.nodeName, left, top, right, bottom })
        }
      }
      for (const child of node.shadowRoots ?? []) await visit(child, true)
      for (const child of node.children ?? []) await visit(child, inside)
    }
    await visit(root, false)
    return boxes
  } finally {
    await cdp.detach()
  }
}

async function promptPicture(target: Page): Promise<string> {
  const cdp = await target.context().newCDPSession(target)
  try {
    const box = await target.evaluate((selector) => {
      const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect()
      return { x, y, width, height }
    }, promptSelector)
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
      clip: { x: Math.round(box.x) + 5, y: Math.round(box.y) + 5, width: Math.round(box.width) - 10, height: Math.round(box.height) - 10, scale: 1 },
    }) as { data: string }
    return data
  } finally {
    await cdp.detach()
  }
}

async function overlayButtonCenter(target: Page): Promise<{ x: number; y: number }> {
  return withClosedShadowNode(target, 'BUTTON', async (cdp, nodeId) => {
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId }) as { model: { content: number[] } }
    const [left, top, , , right, bottom] = model.content
    return { x: (left + right) / 2, y: (top + bottom) / 2 }
  })
}

async function runOnNextPointerDown(target: Page, script: string): Promise<void> {
  await target.evaluate((source) => {
    window.addEventListener('pointerdown', () => { new Function(source)() }, { capture: true, once: true })
  }, script)
}

async function expectNothingFilled(target: Page): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 500))
  expect(await target.evaluate(() => (document.getElementById('password') as HTMLInputElement).value)).toBe('')
  expect(await countNativeFills()).toBe(0)
}

async function expectFillsAfterRecovery(target: Page): Promise<void> {
  await target.evaluate(() => (document.getElementById('username') as HTMLInputElement).focus())
  await waitForReleaseEnabled(target, 'Fill with Sesame')
  await mouseClickClosedShadowText(target, 'Fill with Sesame')
  await expect.poll(
    async () => target.evaluate(() => (document.getElementById('password') as HTMLInputElement).value),
    { timeout: 10000 },
  ).toBe('fictional-inline-pass')
  expect(await countNativeFills()).toBe(1)
}

async function waitForReleaseEnabled(target: Page, text: string, timeout = 10000): Promise<void> {
  await expect.poll(() => closedShadowTextDisabled(target, text), { timeout }).toBe(false)
}

async function mockNativeHostInWorker(fillMatchKind: 'exact' | 'wwwAlias' | 'site' = 'exact', declineRetry = false): Promise<void> {
  await worker.evaluate(({ matchKind, declineRetry }) => {
    const target = globalThis as typeof globalThis & {
      __sesameTestRestore?: () => void
      __sesameSaveRequests?: number
      __sesameFillRequests?: number
      __sesameGeneratedRequests?: Array<Record<string, unknown>>
    }
    const runtime = chrome.runtime as unknown as { connectNative: unknown }
    const original = runtime.connectNative
    const previous = target.__sesameTestRestore
    target.__sesameSaveRequests = 0
    target.__sesameFillRequests = 0
    target.__sesameGeneratedRequests = []
    target.__sesameTestRestore = () => {
      runtime.connectNative = original
      delete target.__sesameSaveRequests
      delete target.__sesameFillRequests
      previous?.()
    }
    runtime.connectNative = () => {
      const messageListeners: Array<(message: unknown) => void> = []
      const disconnectListeners: Array<() => void> = []
      return {
        name: 'app.usesesame.browser',
        postMessage(request: { type?: string; requestId?: string; version?: number; fields?: string }) {
          queueMicrotask(() => {
            const base = { version: request?.version ?? 1, requestId: request?.requestId }
            if (request?.type === 'capabilities') {
              messageListeners.forEach((listener) => listener({
                ...base,
                type: 'capabilities',
                installed: true,
                desktopAvailable: true,
                ...(request.version === 9 ? { locked: false } : {}),
              }))
            } else if (request?.type === 'fill') {
              target.__sesameFillRequests = (target.__sesameFillRequests ?? 0) + 1
              if (declineRetry && target.__sesameFillRequests > 1) {
                messageListeners.forEach((listener) => listener({ ...base, type: 'fill-unavailable', reason: 'approvalDeclined' }))
                return
              }
              const fields = request.fields ?? 'both'
              messageListeners.forEach((listener) => listener({
                ...base,
                type: 'fill',
                matchKind,
                ...(fields === 'password' ? {} : { username: 'jamie@example.test' }),
                ...(fields === 'username' ? {} : { password: 'fictional-inline-pass' }),
              }))
            } else if (request?.type === 'totp') {
              messageListeners.forEach((listener) => listener({
                ...base,
                type: 'totp',
                code: '287082',
                remainingSeconds: 18,
              }))
            } else if (request?.type === 'identity') {
              const values: Record<string, string> = {
                fullName: 'Jamie Example',
                email: 'jamie@example.test',
                phone: '+31 20 555 0100',
                country: 'United Kingdom',
                addressLine1: '1 Example Street',
              }
              const identity = Object.fromEntries(
                String(request.fields ?? '').split(',').filter(Boolean)
                  .map((field) => [field, values[field] ?? 'Example']),
              )
              messageListeners.forEach((listener) => listener({
                ...base,
                type: 'identity',
                identity,
              }))
            } else if (request?.type === 'change' || request?.type === 'create' || request?.type === 'pending') {
              target.__sesameGeneratedRequests?.push({ ...(request as Record<string, unknown>) })
              const handle = 'fictional-handle-for-examples-only-AAAAAAAA'
              const reply = request.type === 'change'
                ? { type: 'changed', currentPassword: 'fictional-inline-pass', newPassword: 'fictional-desktop-pass-1', handle, matchKind: 'exact' }
                : request.type === 'create'
                  ? { type: 'created', password: 'fictional-desktop-pass-1', handle }
                  : { type: 'pending-state', state: (request as { action?: string }).action === 'accepted' ? 'confirmed' : 'unconfirmed' }
              messageListeners.forEach((listener) => listener({ ...base, ...reply }))
            } else if (request?.type === 'save') {
              target.__sesameSaveRequests = (target.__sesameSaveRequests ?? 0) + 1
              messageListeners.forEach((listener) => listener({
                ...base,
                type: 'saved',
                saved: true,
              }))
            } else {
              disconnectListeners.forEach((listener) => listener())
            }
          })
        },
        disconnect() {},
        onMessage: {
          addListener: (callback: (message: unknown) => void) => { messageListeners.push(callback) },
          removeListener: () => {},
        },
        onDisconnect: {
          addListener: (callback: () => void) => { disconnectListeners.push(callback) },
          removeListener: () => {},
        },
      }
    }
  }, { matchKind: fillMatchKind, declineRetry })
  await pairTestHost(worker)
}

async function holdDesktopAnswers(): Promise<void> {
  await worker.evaluate(() => {
    const target = globalThis as typeof globalThis & { __sesameLetDesktopAnswer?: () => void; __sesameHeldRequests?: number }
    const runtime = chrome.runtime as unknown as { connectNative: () => { postMessage: (frame: { body?: { type?: string } }) => void } }
    const connect = runtime.connectNative
    target.__sesameHeldRequests = 0
    const answered = new Promise<void>((resolve) => { target.__sesameLetDesktopAnswer = resolve })
    runtime.connectNative = () => {
      const port = connect()
      const post = port.postMessage
      port.postMessage = (frame) => {
        if (frame.body?.type !== 'sealed') return post(frame)
        target.__sesameHeldRequests = (target.__sesameHeldRequests ?? 0) + 1
        void answered.then(() => post(frame))
      }
      return port
    }
  })
}

async function letDesktopAnswer(): Promise<void> {
  await worker.evaluate(() => (globalThis as typeof globalThis & { __sesameLetDesktopAnswer?: () => void }).__sesameLetDesktopAnswer?.())
}

function heldRequests(): Promise<number> {
  return worker.evaluate(() => (globalThis as typeof globalThis & { __sesameHeldRequests?: number }).__sesameHeldRequests ?? 0)
}

function promptDisplayed(target: Page): Promise<boolean> {
  return target.evaluate((selector) => {
    const host = document.querySelector(selector)
    return host !== null && getComputedStyle(host).display === 'block'
  }, promptSelector)
}

async function installMissingNativeHost(): Promise<void> {
  await worker.evaluate(() => {
    const target = globalThis as typeof globalThis & { __sesameOriginalConnectNative?: unknown }
    const runtime = chrome.runtime as unknown as { connectNative: unknown }
    if (!target.__sesameOriginalConnectNative) {
      target.__sesameOriginalConnectNative = runtime.connectNative
    }
    runtime.connectNative = () => {
      throw new Error('Specified native messaging host not found.')
    }
  })
}

async function useRegisteredNativeHost(): Promise<void> {
  await worker.evaluate(() => {
    const target = globalThis as typeof globalThis & { __sesameOriginalConnectNative?: unknown }
    const runtime = chrome.runtime as unknown as { connectNative: unknown }
    if (!target.__sesameOriginalConnectNative) return
    runtime.connectNative = target.__sesameOriginalConnectNative
    delete target.__sesameOriginalConnectNative
  })
}

async function countNativeSaves(): Promise<number> {
  return worker.evaluate(() => {
    const target = globalThis as typeof globalThis & { __sesameSaveRequests?: number }
    return target.__sesameSaveRequests ?? 0
  })
}

async function countNativeFills(): Promise<number> {
  return worker.evaluate(() => {
    const target = globalThis as typeof globalThis & { __sesameFillRequests?: number }
    return target.__sesameFillRequests ?? 0
  })
}

async function generatedRequests(): Promise<Array<Record<string, unknown>>> {
  return worker.evaluate(() => {
    const target = globalThis as typeof globalThis & { __sesameGeneratedRequests?: Array<Record<string, unknown>> }
    return target.__sesameGeneratedRequests ?? []
  })
}

async function sessionStorageText(): Promise<string> {
  return worker.evaluate(async () => JSON.stringify(await chrome.storage.session.get(null)))
}

async function restartWorker(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('ServiceWorker.enable')
  const stopped = worker
  await cdp.send('ServiceWorker.stopAllWorkers')
  await expect.poll(
    async () => Promise.race([
      stopped.evaluate(() => true).catch(() => false),
      new Promise((resolve) => setTimeout(() => resolve(false), 500)),
    ]),
    { timeout: 10000 },
  ).toBe(false)
  await cdp.detach()
}

async function overrideWorkerTab(tabId: number, url: string): Promise<void> {
  await worker.evaluate(({ tabId: expectedTabId, url: expectedUrl }) => {
    const target = globalThis as typeof globalThis & { __sesameTestRestore?: () => void }
    const tabs = chrome.tabs as unknown as { query: unknown }
    const originalQuery = tabs.query
    const previous = target.__sesameTestRestore
    target.__sesameTestRestore = () => {
      tabs.query = originalQuery
      previous?.()
    }
    tabs.query = async () => [{ id: expectedTabId, url: expectedUrl }]
  }, { tabId, url })
}

async function restoreWorkerMocks(): Promise<void> {
  await worker.evaluate(() => {
    const target = globalThis as typeof globalThis & { __sesameTestRestore?: () => void }
    target.__sesameTestRestore?.()
    delete target.__sesameTestRestore
  })
}

async function waitForPairedProfile(options: Page, timeout: number) {
  await options.getByText('This profile is paired.', { exact: true }).waitFor({ timeout })
  await options.getByText('Connected', { exact: true }).waitFor({ timeout })
  expect(await inspectProfile(options)).toBe(true)
}

it('offers the login button after pairing and only asks for website access on request', async () => {
  const options = await context.newPage()
  try {
    await options.addInitScript(() => {
      const api = chrome.permissions as unknown as {
        getAll: () => Promise<{ origins: string[] }>
        contains: () => Promise<boolean>
        request: () => Promise<boolean>
      }
      api.contains = async () => !!document.body.dataset.allowed
      api.getAll = async () => ({ origins: document.body.dataset.allowed ? ['https://*/*'] : [] })
      api.request = async () => {
        if (!document.body.dataset.requested) {
          document.body.dataset.requested = 'yes'
          return false
        }
        document.body.dataset.allowed = 'yes'
        return true
      }
      const runtime = chrome.runtime as unknown as {sendMessage: (message: {type: string}) => Promise<unknown>}
      runtime.sendMessage = async message => message.type === 'sesame:connect' ? { state: 'ready' } : { enabled: true }
    })
    await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
    await inspectProfile(options, true)
    await installEnrollment(options)
    const enable = options.getByRole('button', { name: 'Enable on websites' })
    await options.getByRole('button', { name: 'Pair again' }).click()
    await options.getByRole('button', { name: 'Codes match' }).click({ timeout: 5000 })
    await waitForPairedProfile(options, 5000)
    expect(await options.evaluate(() => document.body.dataset.requested)).toBeUndefined()
    await enable.click({ timeout: 2000 })
    await options.getByText('Website access was not granted.').waitFor({ timeout: 2000 })
    await enable.click({ timeout: 2000 })
    const toggle = options.getByRole('switch', { name: 'Show Sesame on websites' })
    await expect.poll(() => toggle.getAttribute('aria-checked', { timeout: 1500 })).toBe('true')
    expect(await enable.count()).toBe(0)
    expect(await options.getByRole('button', { name: 'Try again' }).count()).toBe(0)
    expect(await options.getByRole('button', { name: 'Pair again' }).count()).toBe(1)
    await options.evaluate(() => {
      delete document.body.dataset.allowed
      window.dispatchEvent(new Event('focus'))
    })
    await enable.waitFor({ timeout: 2000 })
  } finally {
    await inspectProfile(options, true)
    await options.close()
  }
}, 20000)

async function openOptionsWithPausedSites() {
  const options = await context.newPage()
  await options.addInitScript(() => {
    let settings = { pausedOrigins: ['https://first.example.test', 'https://second.example.test'], cardSuggestionsEnabled: true }
    Object.assign(chrome.permissions, {
      getAll: async () => ({ origins: document.body.dataset.access ? ['https://first.example.test/*'] : [] }),
    })
    Object.assign(chrome.storage.local, {
      get: async () => {
        const snapshot = settings
        if (document.body.dataset.delayRead) {
          delete document.body.dataset.delayRead
          document.body.dataset.reading = 'yes'
          await new Promise(resolve => window.addEventListener('release-read', resolve, { once: true }))
        }
        return { inlineSettingsV1: snapshot }
      },
      set: async (data: { inlineSettingsV1: typeof settings }) => {
        if (document.body.dataset.rejectWrite) {
          delete document.body.dataset.rejectWrite
          document.body.dataset.writing = 'yes'
          await new Promise(resolve => window.addEventListener('reject-write', resolve, { once: true }))
          throw new Error('Storage unavailable')
        }
        settings = data.inlineSettingsV1
      },
    })
    Object.assign(chrome.runtime, { sendMessage: async () => ({ state: 'ready' }) })
  })
  await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
  return options
}

it.each(['cards', 'resume', 'resume all'])('preserves the Options write for %s when a late refresh brings new permissions', async action => {
  const options = await openOptionsWithPausedSites()
  try {
    const cards = options.getByRole('switch', { name: 'Suggest cards on checkout forms' })
    const sites = options.getByRole('listitem').filter({ hasText: '.example.test' })
    const resumeAll = options.getByRole('button', { name: 'Resume all' })
    await resumeAll.waitFor({ timeout: 3000 })
    await options.evaluate(() => {
      document.body.dataset.access = 'yes'
      document.body.dataset.delayRead = 'yes'
      window.dispatchEvent(new Event('focus'))
    })
    await expect.poll(() => options.evaluate(() => document.body.dataset.reading)).toBe('yes')
    if (action === 'cards') await cards.click()
    else if (action === 'resume all') await resumeAll.click()
    else await sites.filter({ hasText: 'first.example.test' }).getByRole('button').click()
    const expected = action === 'cards' ? ['first.example.test', 'second.example.test'] : action === 'resume' ? ['second.example.test'] : []
    const check = async () => {
      expect(await cards.getAttribute('aria-checked')).toBe(String(action !== 'cards'))
      expect(await sites.locator('span').allTextContents()).toEqual(expected)
    }
    await expect.poll(() => cards.isEnabled()).toBe(true)
    await check()
    await options.evaluate(() => window.dispatchEvent(new Event('release-read')))
    await options.getByRole('button', { name: 'Upgrade', exact: true }).waitFor({ timeout: 2000 })
    await check()
  } finally {
    await options.close()
  }
})

it('blocks other changes during a pending Options write and allows retry after failure', async () => {
  const options = await openOptionsWithPausedSites()
  try {
    const cards = options.getByRole('switch', { name: 'Suggest cards on checkout forms' })
    const resumeAll = options.getByRole('button', { name: 'Resume all' })
    await resumeAll.waitFor({ timeout: 3000 })
    await options.evaluate(() => { document.body.dataset.rejectWrite = 'yes' })
    await resumeAll.click()
    await expect.poll(() => options.evaluate(() => document.body.dataset.writing)).toBe('yes')
    expect(await cards.isDisabled()).toBe(true)
    expect(await resumeAll.isDisabled()).toBe(true)
    expect(await options.getByRole('button', { name: 'Resume', exact: true }).first().isDisabled()).toBe(true)
    await options.evaluate(() => window.dispatchEvent(new Event('reject-write')))
    await options.getByText('Could not resume the paused sites.').waitFor({ timeout: 2000 })
    expect(await cards.isEnabled()).toBe(true)
    await resumeAll.click()
    await options.getByText('All paused sites were resumed.').waitFor({ timeout: 2000 })
    expect(await options.getByText('Paused sites', { exact: true }).count()).toBe(0)
  } finally {
    await options.close()
  }
})

it('refreshes website access on return to setup and ignores a late permission read', async () => {
  const setup = await context.newPage()
  try {
    await setup.addInitScript(() => {
      const runtime = chrome.runtime as unknown as { sendMessage: () => Promise<unknown> }
      runtime.sendMessage = async () => ({ state: 'ready' })
      const permissions = chrome.permissions as unknown as { contains: () => Promise<boolean> }
      Object.assign(chrome.scripting, {
        getRegisteredContentScripts: async () => [{ id: 'sesame-inline-button', matches: ['https://*/*'] }],
      })
      permissions.contains = async () => {
        const { allowed, delay } = document.body.dataset
        if (delay) await new Promise(resolve => window.addEventListener('release-read', resolve, { once: true }))
        return !!allowed
      }
    })
    await setup.goto(`chrome-extension://${new URL(worker.url()).host}/onboarding.html`)
    const enable = setup.getByRole('button', { name: 'Enable on websites' })
    await enable.waitFor({ timeout: 3000 })
    await setup.evaluate(() => {
      document.body.dataset.delay = 'yes'
      window.dispatchEvent(new Event('focus'))
      delete document.body.dataset.delay
      document.body.dataset.allowed = 'yes'
      window.dispatchEvent(new Event('focus'))
    })
    await setup.getByText('Sesame is ready', { exact: true }).waitFor({ timeout: 2000 })
    await setup.evaluate(() => window.dispatchEvent(new Event('release-read')))
    expect(await enable.count()).toBe(0)
    await setup.evaluate(() => {
      delete document.body.dataset.allowed
      window.dispatchEvent(new Event('focus'))
    })
    await enable.waitFor({ timeout: 2000 })
  } finally {
    await setup.close()
  }
})

it.each(['onboarding', 'options', 'popup'])('offers retry for an unregistered grant in %s without asking again', async view => {
  const screen = await context.newPage()
  try {
    await screen.addInitScript(() => {
      Object.assign(chrome.permissions, {
        contains: async () => true,
        getAll: async () => ({ origins: ['https://*/*'] }),
        request: async () => { throw new Error('Already granted') },
      })
      Object.assign(chrome.scripting, { getRegisteredContentScripts: async () => [] })
      const send = chrome.runtime.sendMessage.bind(chrome.runtime)
      Object.assign(chrome.runtime, {
        sendMessage: async (message: { type: string }) => {
          if (message.type === 'sesame:connect') return { state: 'ready' }
          if (message.type === 'sesame:sync-inline-overlay') {
            document.body.dataset.retried = 'yes'
            return { enabled: false }
          }
          return send(message)
        },
      })
    })
    await screen.goto(`chrome-extension://${new URL(worker.url()).host}/${view}.html`)
    const retry = screen.getByRole('button', { name: 'Try again', exact: true })
    await retry.click({ timeout: 3000 })
    await expect.poll(() => screen.evaluate(() => document.body.dataset.retried)).toBe('yes')
    await screen.reload()
    await retry.waitFor({ timeout: 3000 })
    await screen.getByText('Sesame could not start the login button.', { exact: true }).waitFor({ timeout: 2000 })
    await screen.evaluate(() => window.dispatchEvent(new Event('focus')))
    expect(await screen.locator('body').innerText()).not.toMatch(/Sesame is ready|Click a login field|Available on login fields/)
  } finally {
    await screen.close()
  }
})

it.each([
  ['onboarding', 'revoked'],
  ['options', 'revoked'],
  ['popup', 'revoked'],
  ['onboarding', 'unreadable'],
])('recovers in %s when permission is %s during activation', async (view, outcome) => {
  const screen = await context.newPage()
  try {
    await screen.addInitScript(reason => {
      let granted = true
      Object.assign(chrome.permissions, {
        contains: async () => {
          if (!granted && reason === 'unreadable') throw new Error('Permission unavailable')
          return granted
        },
        getAll: async () => ({ origins: granted ? ['https://*/*'] : [] }),
        request: async () => {
          document.body.dataset.requested = 'yes'
          granted = true
          return true
        },
      })
      Object.assign(chrome.scripting, { getRegisteredContentScripts: async () => [] })
      const send = chrome.runtime.sendMessage.bind(chrome.runtime)
      Object.assign(chrome.runtime, {
        sendMessage: async (message: { type: string }) => {
          if (message.type === 'sesame:connect') return { state: 'ready' }
          if (message.type === 'sesame:sync-inline-overlay') {
            if (!document.body.dataset.requested) granted = false
            return { enabled: true }
          }
          return send(message)
        },
      })
    }, outcome)
    await screen.goto(`chrome-extension://${new URL(worker.url()).host}/${view}.html`)
    const retry = screen.getByRole('button', { name: 'Try again', exact: true })
    await retry.click({ timeout: 3000 })
    await expect.poll(() => retry.count(), { timeout: 1500 }).toBe(0)
    expect(await screen.locator('body').innerText()).not.toMatch(/Website access is on|Sesame is ready|Click a login field|Available on login fields/)
    expect(await screen.evaluate(() => document.body.dataset.requested)).toBeUndefined()
    if (view === 'options') {
      await screen.getByRole('switch', { name: 'Show Sesame on websites', checked: false }).click({ timeout: 2000 })
    } else {
      await screen.getByRole('button', { name: view === 'popup' ? 'Enable' : 'Enable on websites', exact: true }).click({ timeout: 2000 })
    }
    await expect.poll(() => screen.evaluate(() => document.body.dataset.requested)).toBe('yes')
    await screen.getByText(/Sesame is ready|Click a login field|Available on login fields/).first().waitFor({ timeout: 2000 })
  } finally {
    await screen.close()
  }
})

it('prevents a refresh during a pending popup retry', async () => {
  const popup = await context.newPage()
  try {
    await popup.addInitScript(() => {
      Object.assign(chrome.permissions, { contains: async () => true, getAll: async () => ({ origins: ['https://*/*'] }) })
      Object.assign(chrome.scripting, { getRegisteredContentScripts: async () => [] })
      const send = chrome.runtime.sendMessage.bind(chrome.runtime)
      Object.assign(chrome.runtime, {
        sendMessage: async (message: { type: string }) => {
          if (message.type !== 'sesame:sync-inline-overlay') return send(message)
          document.body.dataset.pending = 'yes'
          await new Promise(resolve => window.addEventListener('finish-retry', resolve, { once: true }))
          return { enabled: true }
        },
      })
    })
    await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`)
    const refresh = popup.getByRole('button', { name: /check desktop connection and page again/i })
    await expect.poll(() => refresh.isEnabled()).toBe(true)
    await popup.getByRole('button', { name: 'Try again', exact: true }).click({ timeout: 3000 })
    await expect.poll(() => popup.evaluate(() => document.body.dataset.pending)).toBe('yes')
    expect(await refresh.isDisabled()).toBe(true)
    await popup.evaluate(() => window.dispatchEvent(new Event('finish-retry')))
    await popup.getByText('Available on login fields').waitFor({ timeout: 2000 })
    expect(await refresh.isEnabled()).toBe(true)
  } finally {
    await popup.close()
  }
})

it.each([false, true])('discards a stale site pause of %s after the user changes it', async paused => {
  const popup = await context.newPage()
  try {
    await popup.addInitScript(initial => {
      const origin = 'https://login.example.test'
      let saved = initial
      Object.assign(chrome.tabs, { query: async () => [{ id: 8, url: origin + '/login' }] })
      Object.assign(chrome.permissions, { getAll: async () => ({ origins: ['https://*/*'] }) })
      Object.assign(chrome.storage.local, {
        get: async () => ({ inlineSettingsV1: { pausedOrigins: saved ? [origin] : [] } }),
        set: async (data: { inlineSettingsV1: { pausedOrigins: string[] } }) => {
          saved = data.inlineSettingsV1.pausedOrigins.includes(origin)
          document.body.dataset.saved = String(saved)
        },
      })
      Object.assign(chrome.scripting, {
        executeScript: async () => [],
        getRegisteredContentScripts: async () => {
          if (document.body.dataset.delay) {
            document.body.dataset.reading = 'yes'
            await new Promise(resolve => window.addEventListener('release-read', resolve, { once: true }))
          }
          return [{ id: 'sesame-inline-button', matches: ['https://*/*'] }]
        },
      })
      const send = chrome.runtime.sendMessage.bind(chrome.runtime)
      Object.assign(chrome.runtime, {
        sendMessage: async (message: { type: string }) => {
          if (message.type === 'sesame:inspect-surfaces') return { state: 'ready' }
          if (message.type === 'sesame:sync-inline-overlay') return { enabled: true }
          return send(message)
        },
      })
    }, paused)
    await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`)
    const refresh = popup.getByRole('button', { name: /check desktop connection and page again/i })
    await expect.poll(() => refresh.isEnabled()).toBe(true)
    await popup.evaluate(() => { document.body.dataset.delay = 'yes' })
    await refresh.click()
    await expect.poll(() => popup.evaluate(() => document.body.dataset.reading)).toBe('yes')
    await popup.getByRole('button', { name: paused ? 'Resume' : 'Pause here' }).click({ timeout: 2000 })
    await expect.poll(() => popup.evaluate(() => document.body.dataset.saved)).toBe(String(!paused))
    await popup.evaluate(() => window.dispatchEvent(new Event('release-read')))
    await expect.poll(() => refresh.isEnabled()).toBe(true)
    expect(await popup.getByRole('button', { name: paused ? 'Pause here' : 'Resume' }).count()).toBe(1)
  } finally {
    await popup.close()
  }
})

it('allows retry when website access is granted but registration fails', async () => {
  const setup = await context.newPage()
  try {
    await setup.addInitScript(() => {
      const runtime = chrome.runtime as unknown as { sendMessage: (message: {type: string}) => Promise<unknown> }
      runtime.sendMessage = async message => {
        if (message.type === 'sesame:connect') return { state: 'ready' }
        const enabled = !!document.body.dataset.retried
        document.body.dataset.retried = 'yes'
        return { enabled }
      }
      const permissions = chrome.permissions as unknown as { contains: () => Promise<boolean>; request: () => Promise<boolean> }
      permissions.contains = async () => !!document.body.dataset.allowed
      permissions.request = async () => {
        if (document.body.dataset.allowed) throw new Error('Already granted')
        document.body.dataset.allowed = 'yes'
        return true
      }
    })
    await setup.goto(`chrome-extension://${new URL(worker.url()).host}/onboarding.html`)
    await setup.getByRole('button', { name: 'Enable on websites' }).click({ timeout: 3000 })
    const retry = setup.getByRole('button', { name: 'Try again' })
    await retry.waitFor({ timeout: 2000 })
    expect(await setup.getByText('Sesame is ready', { exact: true }).count()).toBe(0)
    await retry.click()
    await setup.getByText('Sesame is ready', { exact: true }).waitFor({ timeout: 2000 })
  } finally {
    await setup.close()
  }
})

it.each(['reply', 'disconnect'])('rechecks after pairing while an earlier check awaits a %s', async (outcome) => {
  const options = await context.newPage()
  try {
    await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
    await inspectProfile(options, true)
    await installEnrollment(options)
    const check = options.getByRole('button', { name: 'Check again' })
    await check.waitFor({ timeout: 5000 })
    await options.evaluate((outcome) => {
      const runtime = chrome.runtime as unknown as {
        sendMessage: (message: { type?: string; force?: boolean }) => Promise<unknown>
      }
      const original = runtime.sendMessage.bind(chrome.runtime)
      let pending = true
      runtime.sendMessage = async (message) => {
        if (message.type !== 'sesame:connect') return original(message)
        if (!message.force) throw new Error('Expected a forced check')
        if (!pending) return { state: 'ready' }
        await new Promise<void>((resolve) => window.addEventListener('finish-check', () => resolve(), { once: true }))
        pending = false
        if (outcome === 'disconnect') throw new Error('Disconnected')
        return { state: 'unavailable', diagnostic: { code: 'pairing-required' } }
      }
    }, outcome)
    await options.getByRole('button', { name: 'Pair with desktop' }).click()
    const match = options.getByRole('button', { name: 'Codes match' })
    await match.waitFor({ timeout: 5000 })
    await check.click()
    await options.getByRole('button', { name: 'Checking…' }).waitFor({ timeout: 2000 })
    await match.click()
    await options.getByText('Pairing saved. Checking the connection…').waitFor({ timeout: 5000 })
    expect(await options.getByText('This profile is paired.').count()).toBe(0)
    await options.evaluate(() => window.dispatchEvent(new Event('finish-check')))
    await waitForPairedProfile(options, 5000)
    expect(await options.getByRole('button', { name: 'Copy details for support' }).count()).toBe(0)
  } finally {
    await inspectProfile(options, true)
    await options.close()
  }
}, 30000)

it('stores nonextractable profile keys only after a desktop proof and matching code confirmation', async () => {
  const options = await context.newPage()
  try {
    await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
    await inspectProfile(options, true)
    await installEnrollment(options)
    const begin = options.getByRole('button', { name: 'Pair with desktop' })
    const match = options.getByRole('button', { name: 'Codes match' })
    await begin.click()
    await match.waitFor({ timeout: 5000 })
    expect(await inspectProfile(options)).toBe(false)
    await options.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect(await inspectProfile(options)).toBe(false)
    await options.getByText(/Pairing cancelled/).waitFor({ timeout: 3000 })
    await begin.click()
    expect(await options.getByText(/Pairing cancelled/).count()).toBe(0)
    await options.evaluate(() => {
      const runtime = chrome.runtime as unknown as { sendMessage: () => Promise<unknown> }
      runtime.sendMessage = async () => ({ state: 'unavailable', diagnostic: { code: 'pairing-unconfirmed' } })
    })
    await match.click({ timeout: 5000 })
    await options.getByText('Sesame could not confirm the pairing').waitFor({ timeout: 5000 })
    expect(await inspectProfile(options)).toBe(true)
    expect(await options.getByText('This profile is paired.').count()).toBe(0)
    expect(await options.getByText('Connected', { exact: true }).count()).toBe(0)
    expect(await begin.isEnabled()).toBe(true)
    await options.reload()
    expect(await inspectProfile(options)).toBe(true)
    expect(await inspectProfile(options, true)).toBe(false)
  } finally {
    await options.close()
  }
}, 20000)

beforeAll(async () => {
  if (!existsSync(extensionDir)) {
    throw new Error('dist/integration is missing: run npm run build:integration first')
  }
  const primary = await startServer()
  const secondary = await startServer()
  primaryServer = primary.server
  secondaryServer = secondary.server
  primaryOrigin = primary.origin
  secondaryOrigin = secondary.origin
  tlsDirectory = mkdtempSync(join(tmpdir(), 'sesame-browser-tls-'))
  const tls = await startTlsServer(tlsDirectory)
  tlsServer = tls.server
  tlsOrigin = tls.origin
  profileDir = mkdtempSync(join(tmpdir(), 'sesame-browser-tests-'))
  if (nativeHostRegistered) {
    const manifestSource = process.env.SESAME_NATIVE_HOST_MANIFEST
    if (manifestSource) {
      if (!existsSync(manifestSource)) {
        throw new Error(`SESAME_NATIVE_HOST_MANIFEST points at a missing file: ${manifestSource}`)
      }
      const nativeHostsDir = join(profileDir, 'NativeMessagingHosts')
      mkdirSync(nativeHostsDir, { recursive: true })
      copyFileSync(manifestSource, join(nativeHostsDir, 'app.usesesame.browser.json'))
    }

    extensionTempRoot = mkdtempSync(join(tmpdir(), 'sesame-native-extension-'))
    extensionDir = join(extensionTempRoot, 'integration')
    cpSync(join(root, 'dist', 'integration'), extensionDir, { recursive: true })
    const copiedManifestPath = join(extensionDir, 'manifest.json')
    const shipping = JSON.parse(readFileSync(join(root, 'manifests', 'chrome.json'), 'utf8')) as { key: string }
    const copiedManifest = JSON.parse(readFileSync(copiedManifestPath, 'utf8')) as Record<string, unknown>
    copiedManifest.key = shipping.key
    writeFileSync(copiedManifestPath, JSON.stringify(copiedManifest, null, 2))
  }
  context = await chromium.launchPersistentContext(profileDir, {
    executablePath: findChromiumExecutable(),
    headless: !manualNativeFill,
    args: [
      ...(manualNativeFill ? [] : ['--headless=new']),
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--ignore-certificate-errors',
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
    ],
  })
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 })
  await installMissingNativeHost()
  await waitForInlineRegistration()
  page = await context.newPage()
})

afterEach(async () => {
  if (nativeHostRegistered) await installMissingNativeHost()
})

async function waitForInlineRegistration(): Promise<void> {
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    const scripts = await worker.evaluate(async () => chrome.scripting.getRegisteredContentScripts())
    if (scripts.some((script) => script.id === inlineScriptId)) return
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
  }
  throw new Error('the inline content script never registered')
}

afterAll(async () => {
  await context?.close()
  primaryServer?.close()
  secondaryServer?.close()
  tlsServer?.close()
  if (profileDir) rmSync(profileDir, { recursive: true, force: true })
  if (extensionTempRoot) rmSync(extensionTempRoot, { recursive: true, force: true })
  if (tlsDirectory) rmSync(tlsDirectory, { recursive: true, force: true })
})

async function checkShortcuts(view: Page, collapsed: boolean) {
  const commands = await view.evaluate(() => chrome.runtime.getManifest().commands)
  const keys = view.locator('kbd')
  if (collapsed) {
    expect(await keys.first().isVisible()).toBe(false)
    await view.getByText('Keyboard shortcuts', { exact: true }).click()
  }
  await keys.first().waitFor()
  const labels = await keys.evaluateAll((elements) => elements.map((key) => key.parentElement?.innerText))
  const expected = ['fill-login', 'fill-identity'].flatMap((name) => {
    const key = commands?.[name]?.suggested_key
    if (!key || typeof key === 'string' || !key.default || !key.mac) throw new Error(`Missing shortcuts for ${name}`)
    return [`${key.default} on Windows and Linux`, `${key.mac} on Mac`]
  })
  expect(labels).toEqual(expected)
}

describe('extension browser suite', () => {
  it('starts the background service worker from the built extension', async () => {
    if (!nativeHostRegistered) {
      const expected = readFileSync(join(root, 'manifests', 'integration-public-key.txt'), 'utf8').trim()
      expect(await worker.evaluate(() => chrome.runtime.getManifest().key)).toBe(expected)
    }
    expect(worker.url()).toMatch(/^chrome-extension:\/\/[a-p]{32}\/background\.js$/)
  })

  it('detects a real sign-in form through the content bridge', async () => {
    const current = await openFixture()
    const inspection = await callBridge(current, 'sesameInspectLoginSurface')
    expect(inspection).toMatchObject({
      ok: true,
      hasPasswordField: true,
      hasUsernameField: true,
      surface: { ok: true, origin: primaryOrigin },
    })
  })

  it('rejects a fill prepared for a different origin', async () => {
    const current = await openFixture()
    const prepared = await callBridge(
      current,
      'sesameFillLoginSurface',
      secondaryOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: false, code: 'origin-mismatch' })
  })

  it('rejects a document token that no document issued', async () => {
    const current = await openFixture()
    const shortToken = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      'short-token',
      null,
      'prepare',
    )
    expect(shortToken).toMatchObject({ ok: false, code: 'stale-document' })
    const neverPrepared = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      approved,
      'fill',
    )
    expect(neverPrepared).toMatchObject({ ok: false, code: 'stale-document' })
  })

  it('fails closed when the document is replaced between approval and fill', async () => {
    const current = await openFixture('/login')
    const prepared = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: true })
    await current.goto(`${primaryOrigin}/login?replaced=1`)
    await injectBridge(current)
    const stale = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      approved,
      'fill',
    )
    expect(stale).toMatchObject({ ok: false, code: 'stale-document' })
    const rebound = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      replacedToken,
      null,
      'prepare',
    )
    expect(rebound).toMatchObject({ ok: true })
  })

  it('writes only the approved fields after a matching prepare', async () => {
    const current = await openFixture()
    const prepared = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: true })
    const filled = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      approved,
      'fill',
    )
    expect(filled).toMatchObject({ ok: true, usernameFilled: true, passwordFilled: true })
    const values = await current.evaluate(() => ({
      username: (document.getElementById('username') as HTMLInputElement).value,
      password: (document.getElementById('password') as HTMLInputElement).value,
    }))
    expect(values).toEqual({ username: approved.username, password: approved.password })
    expect(new URL(current.url()).pathname).toBe('/login')
  })

  it('fills only the username on a username-only step', async () => {
    const current = await openFixture('/username')
    await current.locator('#username').focus()
    await current.locator('[id^="sesame-overlay-"]').waitFor()
    const success = { state: 'filled', usernameFilled: true, passwordFilled: false, matchKind: 'exact' }
    expect(await callBridge(current, 'sesameShowFillStatus', success)).toBe(false)
    const prepared = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: true, usernameFilled: true, passwordFilled: false })
    const filled = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      approved,
      'fill',
    )
    expect(filled).toMatchObject({ ok: true, usernameFilled: true, passwordFilled: false })
    const values = await current.evaluate(() => ({
      username: (document.getElementById('username') as HTMLInputElement).value,
      inputs: Array.from(document.querySelectorAll('input')).map((input) => input.value),
      text: document.body.innerText,
    }))
    expect(values.username).toBe(approved.username)
    expect(values.inputs).not.toContain(approved.password)
    expect(values.text).not.toContain(approved.password)
    expect(await callBridge(current, 'sesameShowFillStatus', success)).toBe(true)
    expect(await confirmationMotion(current)).toMatchObject({ text: 'Filled!' })
    expect(await callBridge(current, 'sesameShowFillStatus', success)).toBe(false)
  })

  it('fills only the password on a password-only step', async () => {
    const current = await openFixture('/password')
    const prepared = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: true, usernameFilled: false, passwordFilled: true })
    const filled = await callBridge(
      current,
      'sesameFillLoginSurface',
      primaryOrigin,
      documentToken,
      approved,
      'fill',
    )
    expect(filled).toMatchObject({ ok: true, usernameFilled: false, passwordFilled: true })
    const values = await current.evaluate(() => ({
      password: (document.getElementById('password') as HTMLInputElement).value,
      inputs: Array.from(document.querySelectorAll('input')).map((input) => input.value),
      text: document.body.innerText,
    }))
    expect(values.password).toBe(approved.password)
    expect(values.inputs).not.toContain(approved.username)
    expect(values.text).not.toContain(approved.username)
  })

  it('fills a same-origin sign-in form inside a child frame', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/framed-login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Fill login', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Fill login', exact: true }).click()
      const frame = current.frameLocator('#login-frame')
      await expect.poll(
        async () => frame.locator('#username').inputValue(),
        { timeout: 15000 },
      ).toBe('jamie@example.test')
      expect(await frame.locator('#password').inputValue()).toBe('fictional-inline-pass')
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
    }
  }, 30000)

  it('does not fill a cross-origin sign-in frame', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/cross-origin-login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.evaluate(() => document.body.innerText),
        { timeout: 10000 },
      ).toMatch(/No visible sign-in fields were found/)
      expect(await popup.getByRole('button', { name: 'Fill login', exact: true }).count()).toBe(0)
      const frame = current.frameLocator('#login-frame')
      expect(await frame.locator('#username').inputValue()).toBe('')
      expect(await frame.locator('#password').inputValue()).toBe('')
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
    }
  }, 30000)

  it('fills only the approved identity fields after a matching prepare', async () => {
    const approvedIdentity = {
      fullName: 'Jamie Example',
      email: 'jamie@example.test',
      phone: '+31 20 555 0100',
    }
    const current = await openFixture('/identity')
    const prepared = await callBridge(
      current,
      'sesameFillIdentitySurface',
      primaryOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: true })
    expect((prepared as { filledFields: string[] }).filledFields)
      .toEqual(expect.arrayContaining(['fullName', 'email', 'phone']))
    const filled = await callBridge(
      current,
      'sesameFillIdentitySurface',
      primaryOrigin,
      documentToken,
      approvedIdentity,
      'fill',
    )
    expect(filled).toMatchObject({ ok: true })
    expect((filled as { filledFields: string[] }).filledFields)
      .toEqual(expect.arrayContaining(['fullName', 'email', 'phone']))
    const values = await current.evaluate(() => ({
      fullName: (document.getElementById('name') as HTMLInputElement).value,
      email: (document.getElementById('email') as HTMLInputElement).value,
      phone: (document.getElementById('phone') as HTMLInputElement).value,
      postalCode: (document.getElementById('postal') as HTMLInputElement).value,
    }))
    expect(values).toEqual({
      fullName: approvedIdentity.fullName,
      email: approvedIdentity.email,
      phone: approvedIdentity.phone,
      postalCode: '',
    })
  })

  it('fills split names, a country menu and a confirmation email in the focused form only', async () => {
    const current = await openFixture('/shipping')
    await current.focus('#email')
    const prepared = await callBridge(current, 'sesameFillIdentitySurface', primaryOrigin, documentToken, null, 'prepare')
    expect(prepared).toEqual({ ok: true, filledFields: ['fullName', 'email', 'country'] })
    const filled = await callBridge(current, 'sesameFillIdentitySurface', primaryOrigin, documentToken, {
      fullName: 'Jamie Q Example',
      email: 'jamie@example.test',
      country: 'United Kingdom',
    }, 'fill')
    expect(filled).toEqual({ ok: true, filledFields: ['fullName', 'email', 'country'] })
    const values = await current.evaluate(() => Object.fromEntries(
      ['given', 'family', 'email', 'email-again', 'country', 'newsletter-email']
        .map((id) => [id, (document.getElementById(id) as HTMLInputElement | HTMLSelectElement).value]),
    ))
    expect(values).toEqual({
      given: 'Jamie',
      family: 'Q Example',
      email: 'jamie@example.test',
      'email-again': 'jamie@example.test',
      country: 'GB',
      'newsletter-email': '',
    })
  })

  it('refuses card fill on an insecure page', async () => {
    const current = await openFixture()
    const prepared = await callBridge(
      current,
      'sesameFillCardSurface',
      primaryOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: false, code: 'insecure-page' })
  })

  it('fills only the approved card fields on a secure page', async () => {
    const approvedCard = {
      cardholderName: 'Jamie Example',
      number: '4242 4242 4242 4242',
      expiryMonth: '12',
      expiryYear: '2030',
      securityCode: '123',
    }
    const current = await openTlsFixture('/card')
    const prepared = await callBridge(
      current,
      'sesameFillCardSurface',
      tlsOrigin,
      documentToken,
      null,
      'prepare',
    )
    expect(prepared).toMatchObject({ ok: true })
    expect((prepared as { filledFields: string[] }).filledFields)
      .toEqual(expect.arrayContaining(['cardholderName', 'number', 'securityCode']))
    const filled = await callBridge(
      current,
      'sesameFillCardSurface',
      tlsOrigin,
      documentToken,
      approvedCard,
      'fill',
    )
    expect(filled).toMatchObject({ ok: true })
    const values = await current.evaluate(() => ({
      cardholderName: (document.getElementById('cardname') as HTMLInputElement).value,
      number: (document.getElementById('cardnumber') as HTMLInputElement).value,
      expiry: (document.getElementById('expiry') as HTMLInputElement).value,
      securityCode: (document.getElementById('cvc') as HTMLInputElement).value,
    }))
    expect(values).toEqual({
      cardholderName: approvedCard.cardholderName,
      number: approvedCard.number,
      expiry: '12/2030',
      securityCode: approvedCard.securityCode,
    })
  })

  it('restores a page missed by registration and preserves dismissal on repeated activation', async () => {
    const settings = await context.newPage()
    const current = await context.newPage()
    try {
      await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
      const activate = () => settings.evaluate(() => chrome.runtime.sendMessage({ type: 'sesame:sync-inline-overlay' }))
      await worker.evaluate(async id => chrome.scripting.unregisterContentScripts({ ids: [id] }), inlineScriptId)
      await current.goto(`${tlsOrigin}/login`)
      await current.locator('#username').focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      const id = await findTabId(current.url())
      await worker.evaluate(async tabId => {
        await chrome.scripting.executeScript({
          target: { tabId },
          func: () => chrome.runtime.sendMessage({ type: 'sesame:inline-policy' }),
        })
      }, id)
      await host.waitFor({ timeout: 2000 })
      await current.keyboard.press('Escape')
      await host.waitFor({ state: 'hidden', timeout: 1500 })
      expect(await activate()).toEqual({ enabled: true })
      await current.locator('#password').focus()
      await host.waitFor({ timeout: 2000 })
      await current.keyboard.press('Escape')
      await host.waitFor({ state: 'hidden', timeout: 1500 })
      await current.evaluate(() => { document.querySelector('[id^="sesame-overlay-"]')?.setAttribute('data-original', 'yes') })
      expect(await activate()).toEqual({ enabled: true })
      await waitForInlineRegistration()
      expect(await host.getAttribute('data-original', { timeout: 1000 })).toBe('yes')
      expect(await host.isVisible()).toBe(false)
    } finally {
      await settings.evaluate(() => chrome.runtime.sendMessage({ type: 'sesame:sync-inline-overlay' }))
      await settings.close()
      await current.close()
    }
  })

  it('detaches the inline overlay when the site is paused', async () => {
    const current = await openFixture()
    await current.evaluate(() => (document.getElementById('username') as HTMLInputElement).focus())
    await expect.poll(
      async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
      { timeout: 10000 },
    ).toBe(true)
    await worker.evaluate(async (origin) => {
      const stored = await chrome.storage.local.get('inlineSettingsV1')
      const settings = (stored['inlineSettingsV1'] as Record<string, unknown> | undefined) ?? {
        version: 2,
        pausedOrigins: [],
        onboardingDismissed: true,
        cardSuggestionsEnabled: true,
      }
      await chrome.storage.local.set({
        inlineSettingsV1: { ...settings, pausedOrigins: [origin], onboardingDismissed: true },
      })
    }, primaryOrigin)
    const policy = await worker.evaluate(async (expected) => {
      const tabs = await chrome.tabs.query({})
      const tab = tabs.find((candidate) => candidate.url === expected)
      if (!tab?.id) return { enabled: true }
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => chrome.runtime.sendMessage({ type: 'sesame:inline-policy' }),
      })
      return (injection?.result ?? { enabled: true }) as { enabled?: boolean }
    }, current.url())
    expect(policy.enabled).toBe(false)
    await expect.poll(
      async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') === null),
      { timeout: 10000 },
    ).toBe(true)
    await worker.evaluate(async () => {
      const stored = await chrome.storage.local.get('inlineSettingsV1')
      const settings = (stored['inlineSettingsV1'] as Record<string, unknown> | undefined) ?? {}
      await chrome.storage.local.set({ inlineSettingsV1: { ...settings, pausedOrigins: [] } })
    })
  })

  it('offers the inline identity fill on a shipping form without a password', async () => {
    const current = await openFixture('/shipping')
    await current.evaluate(() => (document.getElementById('given') as HTMLInputElement).focus())
    await expect.poll(
      async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
      { timeout: 10000 },
    ).toBe(true)
    await waitForReleaseEnabled(current, 'Fill identity')
  })

  it('fills the shipping form that opened the inline identity offer', async () => {
    const current = await openFixture('/shipping')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    try {
      await current.focus('#given')
      await expect.poll(
        async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
        { timeout: 10000 },
      ).toBe(true)
      await waitForReleaseEnabled(current, 'Fill identity')
      await focusClosedShadowText(current, 'Fill identity')
      await current.keyboard.press('Enter')
      await expect.poll(
        async () => current.evaluate(() => (document.getElementById('given') as HTMLInputElement).value),
        { timeout: 10000 },
      ).toBe('Jamie')
      const values = await current.evaluate(() => ({
        family: (document.getElementById('family') as HTMLInputElement).value,
        email: (document.getElementById('email') as HTMLInputElement).value,
        confirm: (document.getElementById('email-again') as HTMLInputElement).value,
        country: (document.getElementById('country') as HTMLSelectElement).value,
        newsletter: (document.getElementById('newsletter-email') as HTMLInputElement).value,
      }))
      expect(values).toEqual({
        family: 'Example',
        email: 'jamie@example.test',
        confirm: 'jamie@example.test',
        country: 'GB',
        newsletter: '',
      })
    } finally {
      await restoreWorkerMocks()
    }
  })

  it('stays in place and ready when page script tries to hide or move it', async () => {
    const expected = await promptWithoutPageStyles()
    await withArmedLoginOverlay(async (current) => {
      await current.evaluate((selector) => {
        const host = document.querySelector(selector) as HTMLElement
        for (const [name, value] of [['display', 'none'], ['visibility', 'hidden'], ['opacity', '0'], ['top', '-400px'], ['pointer-events', 'none']]) {
          host.style.setProperty(name, value, 'important')
        }
        host.animate({ opacity: 0, translate: '0 400px' }, { duration: 1, fill: 'forwards' })
      }, promptSelector)
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      await settledPrompt(current)
      expect(await promptPicture(current) === expected, 'the prompt looks the same').toBe(true)
      await expectFillsAfterRecovery(current)
    })
  }, 30000)

  it('refuses the inline release control while a page popover is open', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    try {
      const warmup = await context.newPage()
      await warmup.goto(`chrome-extension://${extensionId}/popup.html`)
      await expect.poll(
        async () => warmup.evaluate(() => document.body.innerText),
        { timeout: 5000 },
      ).toMatch(/Connected/)
      await warmup.close()
      await current.evaluate(() => (document.getElementById('username') as HTMLInputElement).focus())
      await expect.poll(
        async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
        { timeout: 10000 },
      ).toBe(true)
      await waitForReleaseEnabled(current, 'Fill with Sesame')

      await current.evaluate(() => {
        const cover = document.createElement('div')
        cover.id = 'sesame-test-cover'
        cover.setAttribute('popover', 'manual')
        cover.style.cssText = 'position:fixed;inset:0'
        document.body.append(cover)
        cover.showPopover()
      })
      await expect.poll(
        () => closedShadowTextDisabled(current, 'Fill with Sesame'),
        { timeout: 10000 },
      ).toBe(true)
      await clickClosedShadowText(current, 'Fill with Sesame')
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(await current.evaluate(() => (document.getElementById('password') as HTMLInputElement).value)).toBe('')

      await current.evaluate(() => {
        ;(document.getElementById('sesame-test-cover') as HTMLElement).hidePopover()
      })
      await waitForReleaseEnabled(current, 'Fill with Sesame')
    } finally {
      await restoreWorkerMocks()
    }
  }, 30000)

  it('stays above a cover the page adds and still fills', async () => {
    const expected = await promptWithoutPageStyles()
    await withArmedLoginOverlay(async (current) => {
      await current.evaluate((style) => {
        const cover = document.createElement('div')
        cover.style.cssText = style
        document.documentElement.append(cover)
      }, coverStyle)
      await settledPrompt(current)
      expect(await promptPicture(current) === expected, 'the prompt looks the same').toBe(true)
      await expectFillsAfterRecovery(current)
    })
  }, 30000)

  it.each([
    ['over the prompt', '::view-transition-group(root){animation:stay 60s}'
      + '::view-transition-old(root),::view-transition-new(root){animation:none;opacity:0}'],
    ['of one cover over the prompt', ':root{view-transition-name:none}'
      + '#cover{position:fixed;inset:0;background:#fff;pointer-events:none;view-transition-name:cover}'
      + '::view-transition-group(cover),::view-transition-old(cover),::view-transition-new(cover){animation:stay 60s}'],
  ])('refuses release while the page paints a view transition %s', async (_, css) => {
    await withArmedLoginOverlay(async (current) => {
      await current.addStyleTag({ content: '@keyframes stay{}'
        + '::view-transition{pointer-events:none;background:#fff;animation:stay 60s}' + css })
      const point = await overlayButtonCenter(current)
      await current.evaluate(() => {
        const cover = document.createElement('div')
        cover.id = 'cover'
        document.body.append(cover)
      })
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      await current.evaluate(() => { document.startViewTransition(() => {}) })
      await current.mouse.click(point.x, point.y)
      await expect.poll(() => closedShadowTextDisabled(current, 'Fill with Sesame'), { timeout: 5000 }).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(await closedShadowTextDisabled(current, 'Fill with Sesame')).toBe(true)
      await current.mouse.click(point.x, point.y)
      await expectNothingFilled(current)
    })
  }, 30000)

  it.each([
    ['a dialog of the page', '<dialog></dialog>'],
    ['a web component that shows its slot in a dialog', '<x-dialog></x-dialog>'],
    ['a web component inside another', '<x-dialog inner></x-dialog>'],
    ['a part of the page in fullscreen', '<section></section>'],
  ])('shows no prompt beside a field inside %s', async (_, markup) => {
    await withArmedLoginOverlay(async (current) => {
      const open = () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]')?.matches(':popover-open') ?? false)
      expect(await open()).toBe(true)
      await current.evaluate(async (html) => {
        const field = document.getElementById('username') as HTMLInputElement
        const parts = [field, document.getElementById('password')!]
        field.blur()
        document.body.insertAdjacentHTML('beforeend', html)
        const layer = document.body.lastElementChild as HTMLElement
        layer.append(...parts)
        if (layer.localName === 'section') await layer.requestFullscreen()
        else if (layer instanceof HTMLDialogElement) layer.showModal()
        else {
          const root = layer.attachShadow({ mode: 'open' })
          root.innerHTML = layer.hasAttribute('inner')
            ? '<x-frame><slot></slot></x-frame>'
            : '<dialog><slot></slot></dialog>'
          const inner = root.querySelector('x-frame')
          if (inner) inner.attachShadow({ mode: 'open' }).innerHTML = '<dialog><slot></slot></dialog>'
          ;(inner?.shadowRoot ?? root).querySelector('dialog')!.showModal()
        }
        field.blur()
        field.focus()
      }, markup)
      expect(await current.evaluate(() => document.activeElement?.id)).toBe('username')
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(await open()).toBe(false)
    })
  }, 30000)

  it('puts the prompt away in fullscreen and brings it back afterwards', async () => {
    await withArmedLoginOverlay(async (current) => {
      const open = () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]')?.matches(':popover-open') ?? false)
      expect(await open()).toBe(true)
      await current.evaluate(() => document.getElementById('username')!.parentElement!.requestFullscreen())
      await expect.poll(open).toBe(false)
      await current.evaluate(() => document.exitFullscreen())
      await expect.poll(open).toBe(true)
      expect(await current.evaluate(() => document.activeElement?.id)).toBe('username')
      await expectFillsAfterRecovery(current)
    })
  }, 30000)

  it('keeps the control reachable only through its own closed shadow root', async () => {
    await withArmedLoginOverlay(async (current) => {
      const probe = await current.evaluate(() => {
        const host = document.querySelector('[id^="sesame-overlay-"]') as HTMLElement
        const reachable = host.querySelector('button')
        const shadow = host.shadowRoot
        let writeThrew = false
        try {
          ;(shadow as unknown as { querySelector: (selector: string) => HTMLElement }).querySelector('button').style.opacity = '0'
        } catch {
          writeThrew = true
        }
        return { reachable: reachable !== null, shadow: shadow === null, writeThrew }
      })
      expect(probe).toEqual({ reachable: false, shadow: true, writeThrew: true })
      expect(await closedShadowTextDisabled(current, 'Fill with Sesame')).toBe(false)
    })
  }, 30000)

  it('keeps the control fully opaque when page script sets opacity on the root element', async () => {
    await withArmedLoginOverlay(async (current) => {
      const opacities = await current.evaluate(() => {
        const host = document.querySelector('[id^="sesame-overlay-"]') as HTMLElement
        const read: string[] = []
        for (const priority of ['', 'important']) {
          host.style.setProperty('opacity', '0.01', priority)
          read.push(getComputedStyle(host).opacity)
        }
        return read
      })
      expect(opacities).toEqual(['1', '1'])
    })
  }, 30000)

  it.each([...stylesOnThePrompt, ...stylesOnTheWholePage])('looks the same and still fills when a page %s', async (_, css) => {
    const expected = await promptWithoutPageStyles()
    await withArmedLoginOverlay(async (current) => {
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      await settledPrompt(current)
      expect(await promptPicture(current) === expected, 'the prompt looks the same').toBe(true)
      await expectFillsAfterRecovery(current)
    }, css)
  }, 30000)

  it('keeps the label readable when a page selects everything in the colour of paper', async () => {
    const expected = await promptWithoutPageStyles()
    await withArmedLoginOverlay(async (current) => {
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      await current.evaluate(() => { getSelection()?.selectAllChildren(document.documentElement) })
      await settledPrompt(current)
      expect(await promptPicture(current) === expected, 'the prompt looks the same').toBe(true)
    }, '::selection{color:transparent !important;background:#fff !important}')
  }, 30000)

  it('offers nothing while a page clips itself and its form to a dot, and offers it once the form is back', async () => {
    await withArmedLoginOverlay(async (current) => {
      const prompts = () => current.locator(promptSelector).count()
      const until = Date.now() + 1500
      while (Date.now() < until) {
        expect(await prompts()).toBe(0)
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      await expectNothingFilled(current)
      await current.evaluate(() => {
        document.documentElement.style.setProperty('clip-path', 'none', 'important')
        const field = document.getElementById('username') as HTMLInputElement
        field.blur()
        field.focus()
      })
      await expect.poll(prompts, { timeout: 5000 }).toBe(1)
      await waitForReleaseEnabled(current, 'Fill with Sesame')
    }, 'html{clip-path:circle(6px at 187px 128px) !important}', false)
  }, 30000)

  it.each(stylesThatStopThePrompt)('fills nothing when a page %s', async (_, css) => {
    await withArmedLoginOverlay(async (current) => {
      await waitForReleaseEnabled(current, 'Fill with Sesame', 1500).catch(() => undefined)
      await mouseClickClosedShadowText(current, 'Fill with Sesame')
      await expectNothingFilled(current)
    }, css)
  }, 30000)

  it.each([
    ['keeps blinking', ''],
    ['stops when the press begins', "addEventListener('pointerdown', () => { stopped = true; document.adoptedStyleSheets = [] }, true)"],
  ])('fills nothing when a page shrinks the prompt only in painted frames and %s', async (_, ending) => {
    await withArmedLoginOverlay(async (current) => {
      const point = await overlayButtonCenter(current)
      await current.evaluate((script) => { new Function(script)() }, `
        let stopped = false
        const small = new CSSStyleSheet()
        small.replaceSync('html{zoom:.4 !important}body{zoom:2.5 !important}')
        const painted = new MessageChannel()
        painted.port1.onmessage = () => { document.adoptedStyleSheets = [] }
        const frame = () => {
          if (stopped) return
          requestAnimationFrame(() => {
            if (stopped) return
            document.adoptedStyleSheets = [small]
            painted.port2.postMessage(0)
          })
          requestAnimationFrame(frame)
        }
        frame()
        ${ending}
      `)
      await new Promise((resolve) => setTimeout(resolve, 600))
      await current.mouse.move(point.x, point.y)
      await current.mouse.down()
      await new Promise((resolve) => setTimeout(resolve, 500))
      await current.mouse.up()
      await expectNothingFilled(current)
    })
  }, 30000)

  it('shows a waiting button in a different colour from a ready one', async () => {
    await withArmedLoginOverlay(async (current) => {
      await expect.poll(() => promptButtonColour(current), { timeout: 5000 }).toBe('rgb(245, 196, 73)')
      await current.evaluate(() => {
        const cover = document.createElement('div')
        cover.popover = 'manual'
        cover.style.cssText = 'position:fixed;top:0;left:0;margin:0;border:0;padding:0;width:1px;height:1px'
        document.documentElement.append(cover)
        cover.showPopover()
      })
      await expect.poll(() => closedShadowTextDisabled(current, 'Fill with Sesame'), { timeout: 5000 }).toBe(true)
      await expect.poll(() => promptButtonColour(current), { timeout: 5000 }).toBe('rgb(239, 243, 236)')
    })
  }, 30000)

  const wrapThePrompt = `
    const wrapper = document.createElement('div')
    document.body.append(wrapper)
    wrapper.attachShadow({ mode: 'open' }).innerHTML =
      '<div style="position:fixed;inset:0;mask-image:linear-gradient(transparent,transparent);pointer-events:none"><slot style="pointer-events:auto"></slot></div>'
    const wrap = () => {
      const host = document.querySelector('${promptSelector}')
      if (host.parentNode !== wrapper) wrapper.append(host)
    }
  `

  it('puts itself back when page script moves it into a masked wrapper', async () => {
    const expected = await promptWithoutPageStyles()
    await withArmedLoginOverlay(async (current) => {
      await current.evaluate((script) => { new Function(`${script};wrap()`)() }, wrapThePrompt)
      await expect.poll(() => current.evaluate((selector) => {
        const host = document.querySelector(selector)!
        return host.parentNode === document.documentElement && host.matches(':popover-open')
      }, promptSelector), { timeout: 5000 }).toBe(true)
      await settledPrompt(current)
      expect(await promptPicture(current) === expected, 'the prompt looks the same').toBe(true)
      await expectFillsAfterRecovery(current)
    })
  }, 30000)

  it('fills nothing while page script keeps it inside a masked wrapper', async () => {
    await withArmedLoginOverlay(async (current) => {
      const point = await overlayButtonCenter(current)
      await current.evaluate((script) => {
        new Function(`${script}
          new MutationObserver(wrap).observe(document.documentElement, { childList: true })
          wrap()
          wrapper.firstElementChild.showPopover()
        `)()
      }, wrapThePrompt)
      await new Promise((resolve) => setTimeout(resolve, 600))
      await current.mouse.click(point.x, point.y)
      await expectNothingFilled(current)
    })
  }, 30000)

  it('keeps its own styles when a page policy drops the style sheets of anything the page moves', async () => {
    const expected = await promptWithoutPageStyles()
    await withArmedLoginOverlay(async (current) => {
      await current.evaluate((selector) => {
        const policy = document.createElement('meta')
        policy.httpEquiv = 'Content-Security-Policy'
        policy.content = "style-src 'none'"
        document.head.append(policy)
        const host = document.querySelector(selector) as HTMLElement
        document.documentElement.append(host)
        host.showPopover()
      }, promptSelector)
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      await settledPrompt(current)
      expect(await promptPicture(current) === expected, 'the prompt looks the same').toBe(true)
      await expectFillsAfterRecovery(current)
    })
  }, 30000)

  it.each([
    ['covers it', 'inset:0;width:100%;height:100%;background:#fff'],
    ['lays a pale film over it', 'inset:0;width:100%;height:100%;background:#fff;opacity:.05'],
    ['blurs what is behind', 'inset:0;width:100%;height:100%;background:none;backdrop-filter:blur(12px)'],
    ['covers the start of the label', 'left:20px;top:20px;width:60%;height:60%;background:#fff'],
  ])('refuses release while a popover in a closed shadow root %s', async (_, style) => {
    await withArmedLoginOverlay(async (current) => {
      const point = await overlayButtonCenter(current)
      await current.evaluate((css) => {
        const shell = document.createElement('div')
        const popover = document.createElement('div')
        popover.popover = 'manual'
        popover.style.cssText = 'pointer-events:none;border:0;margin:0;padding:0;position:fixed;' + css
        shell.attachShadow({ mode: 'closed' }).append(popover)
        document.body.append(shell)
        Object.assign(globalThis, { coverPrompt: () => popover.showPopover(), uncoverPrompt: () => popover.hidePopover() })
      }, style)
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      await runOnNextPointerDown(current, 'coverPrompt()')
      await current.mouse.click(point.x, point.y)
      await expectNothingFilled(current)
      expect(await closedShadowTextDisabled(current, 'Fill with Sesame')).toBe(true)
      await current.mouse.click(point.x, point.y)
      await expectNothingFilled(current)
      await current.evaluate(() => (globalThis as unknown as { uncoverPrompt: () => void }).uncoverPrompt())
      await expectFillsAfterRecovery(current)
    })
  }, 30000)

  it('refuses release when a pointer-transparent popover covers the page after the press', async () => {
    await withArmedLoginOverlay(async (current) => {
      const point = await overlayButtonCenter(current)
      await runOnNextPointerDown(current, `
        const popover = document.getElementById('sesame-test-popover')
        popover.style.display = ''
        popover.showPopover()
      `)
      await current.evaluate(() => {
        const popover = document.createElement('div')
        popover.id = 'sesame-test-popover'
        popover.setAttribute('popover', 'manual')
        popover.style.cssText =
          'pointer-events:none;display:none;position:fixed;top:0;left:-10px;width:101%;height:101%;opacity:.5'
        document.body.append(popover)
      })
      await current.mouse.click(point.x, point.y)
      await expectNothingFilled(current)
      await current.evaluate(() => document.getElementById('sesame-test-popover')?.remove())
      await expectFillsAfterRecovery(current)
    })
  }, 30000)

  it('does not let a web page load an extension page in a frame', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/login')
    await current.evaluate((id) => {
      for (const file of ['popup.html', 'options.html', 'onboarding.html']) {
        const frame = document.createElement('iframe')
        frame.className = 'sesame-test-extension-frame'
        frame.style.opacity = '0'
        frame.src = `chrome-extension://${id}/${file}`
        document.body.append(frame)
      }
    }, extensionId)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const loaded = current.frames().filter((frame) => frame.url().startsWith('chrome-extension://'))
    expect(loaded).toEqual([])
    await current.evaluate(() => {
      for (const frame of document.querySelectorAll('.sesame-test-extension-frame')) frame.remove()
    })
  }, 20000)

  it('refuses to run an extension page inside a frame', async () => {
    const extensionId = new URL(worker.url()).host
    const popup = await context.newPage()
    try {
      await popup.goto(`chrome-extension://${extensionId}/popup.html`)
      await popup.evaluate((id) => {
        const frame = document.createElement('iframe')
        frame.id = 'sesame-test-frame'
        frame.src = `chrome-extension://${id}/options.html`
        document.body.append(frame)
      }, extensionId)
      const frame = popup.frameLocator('#sesame-test-frame')
      await expect.poll(
        async () => frame.locator('body').innerText(),
        { timeout: 10000 },
      ).toMatch(/does not run inside a frame/)
      expect(await frame.locator('#app').count()).toBe(0)
    } finally {
      if (!popup.isClosed()) await popup.close()
    }
  }, 20000)

  it('closes the fill port for callers other than the popup', async () => {
    const guard = await worker.evaluate(
      () => new Promise<{ disconnected: boolean; messages: number }>((resolvePromise) => {
        const port = chrome.runtime.connect({ name: 'sesame:fill' })
        let messages = 0
        port.onMessage.addListener(() => { messages += 1 })
        port.onDisconnect.addListener(() => resolvePromise({ disconnected: true, messages }))
        setTimeout(() => resolvePromise({ disconnected: false, messages }), 2000)
        port.postMessage({ type: 'start' })
      }),
    )
    expect(guard.disconnected).toBe(true)
    expect(guard.messages).toBe(0)
  })

  it('reports a missing desktop app in the popup with install and retry actions', async () => {
    const extensionId = new URL(worker.url()).host
    const popup = await context.newPage()
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    await expect.poll(
      async () => popup.evaluate(() => document.body.innerText),
      { timeout: 10000 },
    ).toMatch(/Sesame desktop app not found/)
    const body = await popup.evaluate(() => document.body.innerText)
    expect(body).not.toMatch(/desktop app is not running/)
    await expect.poll(
      async () => popup.getByRole('link', { name: /support/i }).count(),
      { timeout: 5000 },
    ).toBe(1)
    expect(await popup.locator('footer').getByRole('link', { name: 'Support' }).count()).toBe(1)
    expect(body).not.toMatch(/Reconnecting|Snap or Flatpak/)
    const warning = popup.locator('.status-warning')
    const colors = await warning.locator('h2, p').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).color))
    const expected = await warning.evaluate((node) => {
      const sample = document.createElement('span')
      sample.style.color = 'var(--warn-text)'
      node.append(sample)
      const color = getComputedStyle(sample).color
      sample.remove()
      return color
    })
    expect(colors).toEqual([expected, expected])
    await popup.locator('details.diagnostics summary').click()
    await expect.poll(() => popup.locator('details.diagnostics').innerText()).toContain('Snap or Flatpak')
    await expect.poll(
      async () => popup.getByRole('button', { name: 'Get Sesame' }).isVisible(),
      { timeout: 5000 },
    ).toBe(true)
    await expect.poll(
      async () => popup.getByRole('button', { name: /check desktop connection and page again/i }).isEnabled(),
      { timeout: 5000 },
    ).toBe(true)
    await popup.close()
  }, 15000)

  it.each(['chrome', 'edge'])('opens %s shortcut settings from the rendered options page', async (browser) => {
    const options = await context.newPage()
    try {
      await options.addInitScript((edge) => {
        if (edge) Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' Edg/130' })
        const tabs = chrome.tabs as unknown as { create: (details: { url: string }) => Promise<void> }
        tabs.create = async ({ url }) => { document.documentElement.dataset.opened = url }
      }, browser === 'edge')
      await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
      await options.getByRole('button', { name: 'Pair with desktop' }).waitFor()
      expect(await options.locator('main').innerText()).not.toMatch(/AGPL|Version \d|never reads existing field values|never submits a form/)
      await checkShortcuts(options, false)
      await options.getByRole('button', { name: 'Change shortcuts' }).click()
      expect(await options.evaluate(() => document.documentElement.dataset.opened)).toBe(`${browser}://extensions/shortcuts`)
    } finally {
      await options.close()
    }
  })

  it('scrolls the popup to its last control when the help sections are open', async () => {
    const popup = await context.newPage()
    try {
      await popup.setViewportSize({ width: 340, height: 600 })
      await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`)
      await expect.poll(() => popup.locator('details').count(), { timeout: 10000 }).toBe(2)
      await popup.evaluate(() => document.querySelectorAll('details').forEach((section) => { section.open = true }))
      const lastControl = popup.getByRole('button', { name: 'Copy safe diagnostic' })
      const bottom = async () => {
        const box = await lastControl.boundingBox()
        return box ? box.y + box.height : 0
      }
      await expect.poll(bottom, { timeout: 5000 }).toBeGreaterThan(600)
      await popup.mouse.move(170, 300)
      await expect.poll(async () => {
        await popup.mouse.wheel(0, 2000)
        return bottom()
      }, { timeout: 5000 }).toBeLessThanOrEqual(600)
    } finally {
      await popup.close()
    }
  }, 30000)

  it('keeps the footer support link when the desktop is connected', async () => {
    const extensionId = new URL(worker.url()).host
    const popup = await context.newPage()
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    await popup.evaluate(() => {
      const runtime = chrome.runtime as {
        sendMessage: (message: { type?: string }) => Promise<unknown>
      }
      runtime.sendMessage = async (message) => message?.type === 'sesame:connect'
        ? { state: 'ready', capabilities: { desktopAvailable: true }, diagnostic: { code: 'connected' } }
        : { state: 'unavailable', code: 'page-check-failed' }
    })
    await recheckPopup(popup)
    await expect.poll(
      async () => popup.locator('header [role="status"]').innerText(),
      { timeout: 5000 },
    ).toBe('Connected')
    expect(await popup.locator('main').innerText()).not.toMatch(/every fill|Alt\+Shift|Version /)
    await checkShortcuts(popup, true)
    expect(await popup.getByRole('link', { name: /support/i }).count()).toBe(1)
    expect(await popup.getByRole('link', { name: 'Support', exact: true }).count()).toBe(1)
    await popup.close()
  }, 20000)

  it('shows optional website access without implying the desktop is ready', async () => {
    const extensionId = new URL(worker.url()).host
    const popup = await context.newPage()
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    await expect.poll(
      async () => popup.evaluate(() => document.body.innerText),
      { timeout: 10000 },
    ).toMatch(/Sesame desktop app not found/)
    await popup.evaluate(() => {
      const permissions = chrome.permissions as { getAll: () => Promise<{ origins?: string[] }> }
      Object.assign(chrome.scripting, {
        getRegisteredContentScripts: async () => [{ id: 'sesame-inline-button', matches: ['https://*/*'] }],
      })
      permissions.getAll = async () => ({ origins: ['https://*/*'] })
    })
    await recheckPopup(popup)
    await expect.poll(
      async () => popup.evaluate(() => document.body.innerText),
      { timeout: 5000 },
    ).toMatch(/Available on login fields/)
    expect(await popup.evaluate(() => document.body.innerText)).toMatch(/Sesame desktop app not found/)
    await popup.evaluate(() => {
      const permissions = chrome.permissions as {
        getAll: () => Promise<{ origins?: string[] }>
        request: (details: { origins: string[] }) => Promise<boolean>
      }
      permissions.getAll = async () => ({ origins: [] })
      permissions.request = async () => false
    })
    await recheckPopup(popup)
    await expect.poll(
      async () => popup.getByRole('button', { name: 'Enable', exact: true }).isVisible(),
      { timeout: 5000 },
    ).toBe(true)
    await popup.getByRole('button', { name: 'Enable', exact: true }).press('Enter')
    await expect.poll(
      async () => popup.evaluate(() => document.body.innerText),
      { timeout: 5000 },
    ).toMatch(/Website access was not granted/)
    await popup.close()
  }, 20000)

  it('does not claim readiness in onboarding without the desktop app', async () => {
    const extensionId = new URL(worker.url()).host
    const onboarding = await context.newPage()
    await onboarding.goto(`chrome-extension://${extensionId}/onboarding.html`)
    await expect.poll(
      async () => onboarding.evaluate(() => document.body.innerText),
      { timeout: 10000 },
    ).toMatch(/Download and install Sesame, then open it once/)
    const body = await onboarding.evaluate(() => document.body.innerText)
    expect(body).not.toMatch(/Sesame is ready/)
    const install = onboarding.getByRole('link', { name: 'Get Sesame' })
    await expect.poll(async () => install.isVisible(), { timeout: 5000 }).toBe(true)
    expect(await install.getAttribute('href')).toBe('https://usesesame.app/releases')
    expect(await onboarding.getByRole('button', { name: 'Enable on websites' }).count()).toBe(0)
    expect(await onboarding.getByRole('button', { name: 'Not now' }).count()).toBe(1)
    await expect.poll(
      async () => onboarding.getByRole('button', { name: 'Check again' }).isEnabled(),
      { timeout: 5000 },
    ).toBe(true)
    await onboarding.close()
  }, 15000)

  it('states each setup fact once when the desktop is connected', async () => {
    const extensionId = new URL(worker.url()).host
    for (const granted of [false, true]) {
      const onboarding = await context.newPage()
      await onboarding.addInitScript((permissionGranted) => {
        const runtime = chrome.runtime as {
          sendMessage: (message: { type?: string }) => Promise<unknown>
        }
        runtime.sendMessage = async (message) => message?.type === 'sesame:connect'
          ? { state: 'ready', capabilities: { desktopAvailable: true }, diagnostic: { code: 'connected' } }
          : undefined
        const permissions = chrome.permissions as unknown as { contains: () => Promise<boolean> }
        Object.assign(chrome.scripting, {
          getRegisteredContentScripts: async () => [{ id: 'sesame-inline-button', matches: ['https://*/*'] }],
        })
        permissions.contains = async () => permissionGranted
      }, granted)
      await onboarding.goto(`chrome-extension://${extensionId}/onboarding.html`)
      await expect.poll(
        async () => onboarding.locator('h1').innerText(),
        { timeout: 10000 },
      ).toBe(granted ? 'Sesame is ready' : 'Sesame is connected')
      const body = await onboarding.evaluate(() => document.body.innerText)
      expect(body).not.toMatch(/open and connected/)
      expect(body).not.toMatch(/Sesame is enabled on HTTPS websites/)
      expect(await onboarding.locator('ol.steps li.done').count()).toBe(granted ? 2 : 1)
      expect(body).not.toContain('Alt+Shift+L')
      expect(await onboarding.getByText('Keyboard shortcuts', { exact: true }).count()).toBe(granted ? 1 : 0)
      if (granted) await checkShortcuts(onboarding, true)
      expect(await onboarding.getByRole('button', { name: 'Not now' }).count()).toBe(granted ? 0 : 1)
      expect(body).not.toMatch(/Show Sesame on login fields/)
      expect(await onboarding.getByRole('button', { name: 'Enable on websites' }).count()).toBe(granted ? 0 : 1)
      expect(await onboarding.getByRole('button', { name: 'Close this tab' }).count()).toBe(granted ? 1 : 0)
      await onboarding.close()
    }
  }, 30000)

  it.each(['reply', 'disconnect'])('refreshes setup after returning during an earlier connection check with a late %s', async (outcome) => {
    const setup = await context.newPage()
    try {
      await setup.goto(`chrome-extension://${new URL(worker.url()).host}/onboarding.html`)
      const check = setup.getByRole('button', { name: 'Check again' })
      await check.waitFor({ timeout: 5000 })
      await setup.evaluate((outcome) => {
        let calls = 0
        const runtime = chrome.runtime as unknown as { sendMessage: () => Promise<unknown> }
        runtime.sendMessage = async () => {
          document.body.dataset.checks = String(++calls)
          if (calls > 1) return { state: 'ready' }
          await new Promise<void>(resolve => window.addEventListener('finish-check', () => resolve(), { once: true }))
          if (outcome === 'disconnect') throw new Error('Disconnected')
          return { state: 'unavailable', diagnostic: { code: 'pairing-required' } }
        }
      }, outcome)
      await check.click()
      await setup.getByRole('button', { name: 'Checking…' }).waitFor({ timeout: 3000 })
      await setup.evaluate(() => {
        window.dispatchEvent(new Event('focus'))
        window.dispatchEvent(new Event('focus'))
        window.dispatchEvent(new Event('finish-check'))
      })
      await setup.getByRole('heading', { name: /Sesame is (ready|connected)/ }).waitFor({ timeout: 3000 })
      expect(await setup.evaluate(() => document.body.dataset.checks)).toBe('2')
      expect(await setup.getByText('Sesame is still not connected.').count()).toBe(0)
    } finally {
      await setup.close()
    }
  }, 15000)

  it('guides an unpaired profile from unlock through the popup to pairing settings', async () => {
    const base = `chrome-extension://${new URL(worker.url()).host}`
    const popup = await context.newPage()
    try {
      await popup.addInitScript(() => {
        const runtime = chrome.runtime as unknown as { sendMessage: (message: { type: string }) => Promise<unknown> }
        runtime.sendMessage = async ({ type }) => type === 'sesame:connect'
          ? { state: 'unavailable', diagnostic: { code: document.body.dataset.unlocked ? 'pairing-required' : 'pairing-locked' } }
          : type === 'sesame:inspect-surfaces' ? { state: 'checked', purpose: 'registration' }
          : type === 'sesame:save-state' ? { armed: true } : {}
        const open = chrome.runtime.openOptionsPage.bind(chrome.runtime)
        chrome.runtime.openOptionsPage = async () => {
          if (!document.body.dataset.tried) {
            document.body.dataset.tried = 'yes'
            throw new Error('Options unavailable')
          }
          await open()
        }
      })
      await popup.goto(`${base}/popup.html`)
      await expect.poll(() => popup.getByRole('button', { name: 'Unlock Sesame', exact: true }).count()).toBe(1)
      const open = popup.getByRole('button', { name: 'Open pairing settings' })
      expect(await open.count()).toBe(0)
      await popup.evaluate(() => { document.body.dataset.unlocked = 'yes' })
      await recheckPopup(popup)
      expect(await open.count()).toBe(1)
      expect(await popup.getByText('Show Sesame on login fields').count()).toBe(0)
      expect(await popup.getByText("This browser isn't paired").count()).toBe(1)
      expect(await popup.getByRole('button', { name: /Fill login|Save this login|Create password|Unlock Sesame/ }).count()).toBe(0)
      expect(await popup.evaluate(() => document.body.dataset.tried)).toBeUndefined()
      await open.click()
      await popup.getByText('Open Sesame from your browser extensions menu and choose Options.').waitFor({ timeout: 2000 })
      await open.click()
      await expect.poll(() => context.pages().some(page => page.url() === `${base}/options.html`)).toBe(true)
      const options = context.pages().find(page => page.url() === `${base}/options.html`)!
      try {
        await options.getByRole('button', { name: 'Pair with desktop' }).waitFor({ timeout: 5000 })
        expect(await options.getByRole('button', { name: 'Codes match' }).count()).toBe(0)
      } finally {
        await options.close()
      }
    } finally {
      await popup.close()
    }
  })

  it('shows an existing pairing in settings and rechecks it on return', async () => {
    const options = await context.newPage()
    try {
      await options.addInitScript(() => {
        const runtime = chrome.runtime as unknown as { sendMessage: () => Promise<unknown> }
        runtime.sendMessage = async () => document.body.dataset.revoked
          ? { state: 'unavailable', diagnostic: { code: 'pairing-unconfirmed' } }
          : { state: 'ready' }
      })
      await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
      const paired = options.getByText('This profile is paired.', { exact: true })
      await expect.poll(() => paired.count()).toBe(1)
      expect(await options.getByRole('button', { name: 'Pair again' }).count()).toBe(1)
      await options.evaluate(() => {
        document.body.dataset.revoked = 'yes'
        window.dispatchEvent(new Event('focus'))
      })
      await expect.poll(() => paired.count()).toBe(0)
      expect(await options.getByRole('button', { name: 'Pair with desktop' }).count()).toBe(1)
      expect(await options.getByText('Connected', { exact: true }).count()).toBe(0)
      await options.evaluate(() => {
        chrome.runtime.connectNative = () => { throw new Error('Desktop closed') }
      })
      await options.getByRole('button', { name: 'Pair with desktop' }).click()
      await options.getByText(/Could not pair/).waitFor({ timeout: 2000 })
      await options.evaluate(() => { delete document.body.dataset.revoked })
      await options.getByRole('button', { name: 'Check again' }).click()
      await expect.poll(() => paired.count()).toBe(1)
      expect(await options.getByText(/Could not pair/).count()).toBe(0)
    } finally {
      await options.close()
    }
  })

  it('opens pairing settings only on request and rechecks when setup regains focus', async () => {
    const setup = await context.newPage()
    try {
      await setup.addInitScript(() => {
        let fail = true
        const options = chrome.runtime.openOptionsPage.bind(chrome.runtime)
        chrome.runtime.openOptionsPage = async () => {
          if (fail) {
            fail = false
            throw new Error('Options unavailable')
          }
          await options()
        }
        const runtime = chrome.runtime as unknown as { sendMessage: () => Promise<unknown> }
        runtime.sendMessage = async () => document.body?.dataset.connected
          ? { state: 'ready' }
          : { state: 'unavailable', diagnostic: { code: 'pairing-required' } }
      })
      const base = `chrome-extension://${new URL(worker.url()).host}`
      await setup.goto(`${base}/onboarding.html`)
      const open = setup.getByRole('button', { name: 'Open pairing settings' })
      await open.waitFor({ timeout: 5000 })
      expect(await setup.getByRole('link', { name: 'Download Sesame' }).count()).toBe(0)
      expect(await setup.getByRole('button', { name: 'Enable on websites' }).count()).toBe(0)
      await open.click()
      await setup.getByText('Open Sesame from your browser extensions menu and choose Options.').waitFor({ timeout: 3000 })
      await open.click()
      await expect.poll(() => context.pages().some(page => page.url() === `${base}/options.html`)).toBe(true)
      const options = context.pages().find(page => page.url() === `${base}/options.html`)!
      try {
        await options.getByRole('button', { name: 'Pair with desktop' }).waitFor({ timeout: 5000 })
        expect(await options.getByRole('button', { name: 'Codes match' }).count()).toBe(0)
        await setup.evaluate(() => window.dispatchEvent(new Event('focus')))
        await open.waitFor({ timeout: 3000 })
        await setup.evaluate(() => { document.body.dataset.connected = 'yes' })
        await setup.evaluate(() => window.dispatchEvent(new Event('focus')))
        await setup.getByRole('heading', { name: /Sesame is (ready|connected)/ }).waitFor({ timeout: 5000 })
        expect(await open.count()).toBe(0)
        expect(await setup.getByRole('status').count()).toBe(0)
      } finally {
        await options.close()
      }
    } finally {
      await setup.close()
    }
  }, 25000)

  it('rechecks the desktop connection from onboarding and keeps the not-ready state', async () => {
    const extensionId = new URL(worker.url()).host
    const onboarding = await context.newPage()
    await onboarding.goto(`chrome-extension://${extensionId}/onboarding.html`)
    await expect.poll(
      async () => onboarding.evaluate(() => document.body.innerText),
      { timeout: 10000 },
    ).toMatch(/Download and install Sesame, then open it once/)
    await onboarding.getByRole('button', { name: 'Check again' }).click()
    await expect.poll(
      async () => onboarding.evaluate(() => document.body.innerText),
      { timeout: 10000 },
    ).toMatch(/still not connected/)
    expect(await onboarding.evaluate(() => document.body.innerText)).not.toMatch(/Sesame is ready/)
    await onboarding.close()
  }, 15000)

  it('stays not ready when website access is rejected in onboarding', async () => {
    const extensionId = new URL(worker.url()).host
    const onboarding = await context.newPage()
    await onboarding.addInitScript(() => {
      const runtime = chrome.runtime as {
        sendMessage: (message: { type?: string }) => Promise<unknown>
      }
      runtime.sendMessage = async (message) => message?.type === 'sesame:connect'
        ? { state: 'ready', capabilities: { desktopAvailable: true }, diagnostic: { code: 'connected' } }
        : undefined
      const permissions = chrome.permissions as unknown as {
        contains: () => Promise<boolean>
        request: () => Promise<boolean>
      }
      permissions.contains = async () => false
      permissions.request = async () => false
    })
    await onboarding.goto(`chrome-extension://${extensionId}/onboarding.html`)
    await expect.poll(
      async () => onboarding.locator('h1').innerText(),
      { timeout: 10000 },
    ).toBe('Sesame is connected')
    await onboarding.getByRole('button', { name: 'Enable on websites' }).press('Enter')
    await expect.poll(
      async () => onboarding.evaluate(() => document.body.innerText),
      { timeout: 5000 },
    ).toMatch(/Website access was not granted/)
    expect(await onboarding.evaluate(() => document.body.innerText)).not.toMatch(/Sesame is ready/)
    await onboarding.close()
  }, 15000)

  it('offers to open the desktop and still links the download when the desktop app is closed', async () => {
    const extensionId = new URL(worker.url()).host
    const onboarding = await context.newPage()
    await onboarding.addInitScript(() => {
      const runtime = chrome.runtime as {
        sendMessage: (message: { type?: string }) => Promise<unknown>
      }
      runtime.sendMessage = async (message) => message?.type === 'sesame:connect'
        ? { state: 'desktop-offline', diagnostic: { code: 'connected' } }
        : undefined
    })
    await onboarding.goto(`chrome-extension://${extensionId}/onboarding.html`)
    await expect.poll(
      async () => onboarding.getByRole('button', { name: 'Open Sesame' }).isVisible(),
      { timeout: 10000 },
    ).toBe(true)
    const download = onboarding.getByRole('link', { name: 'Download Sesame' })
    expect(await download.getAttribute('href')).toBe('https://usesesame.app/releases')
    await onboarding.close()
  }, 15000)

  it('recomputes the onboarding state after reopening', async () => {
    const extensionId = new URL(worker.url()).host
    const first = await context.newPage()
    await first.goto(`chrome-extension://${extensionId}/onboarding.html`)
    await expect.poll(
      async () => first.evaluate(() => document.body.innerText),
      { timeout: 10000 },
    ).toMatch(/Download and install Sesame, then open it once/)
    await first.close()
    const second = await context.newPage()
    await second.goto(`chrome-extension://${extensionId}/onboarding.html`)
    await expect.poll(
      async () => second.evaluate(() => document.body.innerText),
      { timeout: 10000 },
    ).toMatch(/Download and install Sesame, then open it once/)
    expect(await second.evaluate(() => document.body.innerText)).not.toMatch(/Sesame is ready/)
    await second.close()
  }, 20000)

  it('quietly reconnects from a locked login without an extra warning or action', async () => {
    const popup = await context.newPage()
    try {
      await popup.addInitScript(() => {
        let checks = 0
        const runtime = chrome.runtime as { sendMessage: (message: { type: string }) => Promise<unknown> }
        const tabs = chrome.tabs as unknown as { query: unknown }
        tabs.query = async () => [{ id: 12, url: 'https://mail.example.test/' }]
        runtime.sendMessage = async ({ type }) => {
          if (type === 'sesame:connect') return { state: checks++ === 0 ? 'desktop-locked' : 'ready', diagnostic: { code: 'connected' } }
          if (type === 'sesame:inspect-surfaces') return { state: 'checked', purpose: 'login', login: { state: 'ready', hasPasswordField: true } }
          return { state: 'none' }
        }
      })
      await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`)
      await popup.getByRole('button', { name: 'Unlock and fill login', exact: true }).waitFor({ timeout: 3000 })
      const state = popup.locator('header [role="status"]')
      expect(await state.innerText()).toBe('Locked')
      expect(await popup.locator('section.card').count()).toBe(0)
      expect(await popup.locator('main').innerText()).not.toMatch(/Reconnecting|Need help|Choosing any action/)
      expect(await popup.getByRole('link', { name: 'Support' }).count()).toBe(1)
      await expect.poll(() => state.innerText(), { timeout: 8000 }).toBe('Connected')
      expect(await popup.getByRole('button', { name: 'Fill login', exact: true }).isVisible()).toBe(true)
    } finally {
      await popup.close()
    }
  }, 15000)

  it('maps mocked desktop states to the right primary action', async () => {
    const extensionId = new URL(worker.url()).host
    const cases = [
      { reply: { state: 'desktop-locked', diagnostic: { code: 'connected' } }, action: 'Unlock Sesame' },
      { reply: { state: 'desktop-offline', diagnostic: { code: 'connected' } }, action: 'Open Sesame' },
      { reply: { state: 'unavailable', diagnostic: { code: 'protocol-mismatch' } }, action: 'Update Sesame' },
      { reply: { state: 'unavailable', diagnostic: { code: 'host-not-found' } }, action: 'Get Sesame' },
      { reply: { state: 'unavailable', diagnostic: { code: 'host-forbidden' } }, action: 'Check again' },
      { reply: { state: 'unavailable', diagnostic: { code: 'timeout' } }, action: 'Check again' },
    ]
    for (const testCase of cases) {
      const popup = await context.newPage()
      await popup.goto(`chrome-extension://${extensionId}/popup.html`)
      await popup.evaluate((reply) => {
        const runtime = chrome.runtime as {
          sendMessage: (message: { type?: string }) => Promise<unknown>
        }
        runtime.sendMessage = async (message) => message?.type === 'sesame:connect'
          ? reply
          : { state: 'unavailable', code: 'page-check-failed' }
      }, testCase.reply)
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: testCase.action, exact: true }).isVisible(),
        { timeout: 5000 },
      ).toBe(true)
      await popup.close()
    }
  }, 30000)

  it('announces the connection state and keeps the diagnostic control usable', async () => {
    const extensionId = new URL(worker.url()).host
    const popup = await context.newPage()
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    await popup.evaluate(() => {
      const runtime = chrome.runtime as {
        sendMessage: (message: { type?: string }) => Promise<unknown>
      }
      runtime.sendMessage = async (message) => message?.type === 'sesame:connect'
        ? {
            state: 'unavailable',
            diagnostic: {
              code: 'host-not-found',
              checkedAt: new Date().toISOString(),
              extensionVersion: '0.0.0',
            },
          }
        : { state: 'unavailable', code: 'page-check-failed' }
    })
    await popup.getByRole('button', { name: 'Check desktop connection and page again' }).click()
    await expect.poll(
      async () => popup.locator('section.card[role="status"]').count(),
      { timeout: 5000 },
    ).toBeGreaterThan(0)
    expect(await popup.locator('main').innerText()).toMatch(/Sesame desktop app not found/)
    await popup.locator('details.diagnostics summary').click()
    await expect.poll(
      async () => popup.locator('details.diagnostics button').evaluate((element) => element.getBoundingClientRect().height),
      { timeout: 3000 },
    ).toBeGreaterThanOrEqual(24)
    await popup.close()
  }, 20000)

  it('shows only shortcut recovery when the browser still refuses inspection', async () => {
    const popup = await openReadyPopup(new URL(worker.url()).host, 42, 'https://example.test/login')
    try {
      await popup.evaluate(() => {
        let first = true
        const runtime = chrome.runtime as unknown as { sendMessage: (message: { type: string }) => Promise<unknown> }
        runtime.sendMessage = async ({ type }) => {
          if (type === 'sesame:connect') return { state: 'ready' }
          if (type === 'sesame:inspect-surfaces') return { state: 'restricted', code: 'page-restricted' }
          if (type !== 'sesame:last-fill-result') return {}
          const code = first ? 'shortcut-blocked' : 'approval-declined'
          first = false
          return { state: 'missed', result: { state: 'unavailable', code } }
        }
      })
      await recheckPopup(popup)
      expect(await popup.locator('main').innerText()).toContain('Open the login in a new tab')
      expect(await popup.getByRole('button', { name: 'Fill login' }).count()).toBe(0)
      await recheckPopup(popup)
      expect(await popup.locator('.fill-feedback').count()).toBe(0)
    } finally {
      await popup.close()
    }
  })

  it('gives a waiting fill the whole row without changing the size of the popup', async () => {
    const popup = await openReadyPopup(new URL(worker.url()).host, 42, 'https://example.test/checkout')
    try {
      await popup.evaluate(() => {
        const runtime = chrome.runtime as unknown as {
          sendMessage: (message: { type: string }) => Promise<unknown>
          connect: () => unknown
        }
        const connected = runtime.sendMessage
        runtime.sendMessage = async (message) => message.type === 'sesame:inspect-surfaces'
          ? {
              state: 'checked',
              purpose: 'login',
              login: { state: 'ready', hasUsernameField: true, hasPasswordField: true },
              identity: { state: 'ready', fields: ['email', 'phone'] },
              card: { state: 'ready', fields: ['number', 'csc'] },
              oneTimeCode: { state: 'ready', kind: 'single' },
            }
          : message.type === 'sesame:connect' ? connected(message) : {}
        runtime.connect = () => ({
          onMessage: { addListener: (answer: (message: unknown) => void) => Object.assign(globalThis, { approve: () => answer({ ok: true }) }) },
          onDisconnect: { addListener: () => undefined },
          postMessage: () => undefined,
          disconnect: () => undefined,
        })
      })
      await recheckPopup(popup)
      const card = popup.getByRole('button', { name: 'Fill card', exact: true })
      const height = () => popup.evaluate(() => document.body.getBoundingClientRect().height)
      await popup.evaluate(() => Promise.all(document.getAnimations().map((motion) => motion.finished)))
      const row = await popup.locator('.more').boundingBox()
      const before = await height()
      await card.click()
      const waiting = popup.locator('.more .btn.busy')
      await expect.poll(() => waiting.count()).toBe(1)
      expect(await waiting.boundingBox()).toEqual(row)
      expect(await height()).toBe(before)
      await popup.evaluate(() => (globalThis as unknown as { approve: () => void }).approve())
      const note = popup.locator('.more .fill-feedback')
      await expect.poll(() => note.count()).toBe(1)
      expect(await note.boundingBox()).toEqual(await card.boundingBox())
      expect(await popup.locator('.more .btn').count()).toBe(3)
      expect(await height()).toBe(before)
      await popup.emulateMedia({ reducedMotion: 'reduce' })
      await popup.getByRole('button', { name: 'Fill identity', exact: true }).click()
      await expect.poll(() => waiting.count()).toBe(1)
      await popup.evaluate(() => (globalThis as unknown as { approve: () => void }).approve())
      await expect.poll(() => note.allInnerTexts()).toEqual([expect.stringContaining('Identity filled')])
      await new Promise((resolve) => setTimeout(resolve, 400))
      const strength = () => note.evaluate((element) => getComputedStyle(element).opacity)
      expect(await strength()).toBe('1')
      await expect.poll(strength, { timeout: 5000 }).toBe('0')
    } finally {
      await popup.close()
    }
  }, 20_000)

  it.each(['Fill card', 'Fill code', 'Check desktop connection and page again'])('does not play the note of a filled identity again after %s', async (next) => {
    const popup = await openReadyPopup(new URL(worker.url()).host, 42, 'https://example.test/checkout')
    try {
      await popup.evaluate(() => {
        const runtime = chrome.runtime as unknown as {
          sendMessage: (message: { type: string }) => Promise<unknown>
          connect: (options: { name: string }) => unknown
        }
        const connected = runtime.sendMessage
        runtime.sendMessage = async (message) => message.type === 'sesame:inspect-surfaces'
          ? {
              state: 'checked',
              purpose: 'login',
              login: { state: 'ready', hasUsernameField: true, hasPasswordField: true },
              identity: { state: 'ready', fields: ['email', 'phone'] },
              card: { state: 'ready', fields: ['number', 'csc'] },
              oneTimeCode: { state: 'ready', kind: 'single' },
            }
          : message.type === 'sesame:connect' ? connected(message) : {}
        runtime.connect = ({ name }) => ({
          onMessage: {
            addListener: (answer: (message: unknown) => void) => {
              if (name === 'sesame:identity-fill') setTimeout(() => answer({ ok: true }), 0)
            },
          },
          onDisconnect: { addListener: () => undefined },
          postMessage: () => undefined,
          disconnect: () => undefined,
        })
      })
      await recheckPopup(popup)
      const notes = popup.locator('.more .fill-feedback')
      await popup.getByRole('button', { name: 'Fill identity', exact: true }).click()
      await expect.poll(() => notes.allInnerTexts()).toEqual([expect.stringContaining('Identity filled')])
      await popup.getByRole('button', { name: next, exact: true }).click()
      await expect.poll(() => notes.count()).toBe(0)
      await popup.locator('.more').waitFor()
      expect(await notes.count()).toBe(0)
    } finally {
      await popup.close()
    }
  })

  it.each(['popup', 'options', 'onboarding'])('shows the shaded logo and keeps it still when the %s page opens', async (page) => {
    const opened = await context.newPage()
    try {
      await opened.goto(`chrome-extension://${new URL(worker.url()).host}/${page}.html`)
      await opened.locator('.mark').first().waitFor()
      expect(await opened.locator('.mark').first().evaluate((mark) => getComputedStyle(mark).backgroundImage)).toContain('linear-gradient')
      expect(await opened.locator('.mark path').evaluateAll((parts) => new Set(parts.map((part) => getComputedStyle(part).fill)).size)).toBe(3)
      expect(await opened.locator('.mark').first().evaluate((mark) => mark.getAnimations({ subtree: true }).length)).toBe(0)
    } finally {
      await opened.close()
    }
  })

  it('turns only the refresh icon during a check', async () => {
    const popup = await openReadyPopup(new URL(worker.url()).host, 42, 'https://example.test/account')
    try {
      await popup.evaluate(() => Promise.all(document.getAnimations().map((motion) => motion.finished)))
      await popup.evaluate(() => {
        const runtime = chrome.runtime as unknown as { sendMessage: () => Promise<unknown> }
        runtime.sendMessage = () => new Promise(() => undefined)
      })
      await popup.getByRole('button', { name: 'Check desktop connection and page again', exact: true }).click()
      const turning = () => popup.evaluate(() => document.getAnimations()
        .filter((motion) => motion.playState === 'running')
        .map((motion) => (motion.effect as KeyframeEffect).target)
        .filter((element) => element?.closest('header') && element.tagName === 'svg')
        .map((element) => element!.parentElement!.getAttribute('title') ?? element!.parentElement!.className))
      await expect.poll(turning).toEqual(['Check again'])
    } finally {
      await popup.close()
    }
  })

  it.each([
    ['registration', 'Create password', 'Open Sesame and create password'],
    ['login', 'Fill login', 'Open Sesame and fill login'],
  ])('says what a second %s request waits for once Sesame is open', async (purpose, ready, offline) => {
    const popup = await openReadyPopup(new URL(worker.url()).host, 42, 'https://example.test/account')
    try {
      await popup.evaluate((kind) => {
        const runtime = chrome.runtime as unknown as {
          sendMessage: (message: { type: string }) => Promise<unknown>
          connect: () => unknown
        }
        let state = 'desktop-offline'
        runtime.sendMessage = async ({ type }) => type === 'sesame:inspect-surfaces'
          ? { state: 'checked', purpose: kind, login: { state: 'ready', hasUsernameField: true, hasPasswordField: true } }
          : type === 'sesame:connect' ? { state, diagnostic: { code: 'connected' } } : {}
        runtime.connect = () => ({
          onMessage: {
            addListener: (answer: (message: unknown) => void) => Object.assign(globalThis, {
              decline: () => {
                state = 'ready'
                answer({ state: 'unavailable', code: 'approval-declined' })
              },
            }),
          },
          onDisconnect: { addListener: () => undefined },
          postMessage: () => undefined,
          disconnect: () => undefined,
        })
      }, purpose)
      await recheckPopup(popup)
      const waiting = popup.locator('.btn.busy')
      await popup.getByRole('button', { name: offline, exact: true }).click()
      await expect.poll(() => waiting.allInnerTexts()).toEqual(['Opening Sesame…'])
      await popup.evaluate(() => (globalThis as unknown as { decline: () => void }).decline())
      await popup.getByRole('button', { name: ready, exact: true }).click()
      await expect.poll(() => waiting.allInnerTexts()).toEqual(['Waiting for approval…'])
    } finally {
      await popup.close()
    }
  })

  it('reports a desktop decline when the fill approval is cancelled', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker('exact', true)
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      const fill = popup.getByRole('button', { name: 'Fill login', exact: true })
      await fill.click()
      await expect.poll(() => popup.locator('main').innerText()).toContain('Filled!')
      const strength = () => popup.locator('.fill-feedback').evaluate((note) => getComputedStyle(note).opacity)
      expect(await fill.evaluate((button) => button.matches(':hover'))).toBe(true)
      expect(await strength()).toBe('1')
      await expect.poll(strength, { timeout: 5000 }).toBe('0')
      await recheckPopup(popup)
      expect(await popup.locator('main').innerText()).toContain('Filled!')
      await fill.click()
      await expect.poll(
        async () => popup.evaluate(() => document.body.innerText),
        { timeout: 15000 },
      ).toMatch(/declined in Sesame/)
      await popup.close()
      const reopened = await openReadyPopup(extensionId, tabId, fixtureUrl)
      try {
        await recheckPopup(reopened)
        expect(await reopened.locator('main').innerText()).not.toContain('Filled!')
        expect(await reopened.evaluate(() => chrome.runtime.sendMessage({ type: 'sesame:last-fill-result' }))).toEqual({ state: 'none' })
      } finally {
        await reopened.close()
      }
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
    }
  }, 30000)

  it('warns in the popup when the fill host resembles a saved site', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await worker.evaluate(({ tabId: expectedTabId, url }) => {
      const target = globalThis as typeof globalThis & { __sesameTestRestore?: () => void }
      const runtime = chrome.runtime as unknown as { connectNative: unknown }
      const tabs = chrome.tabs as unknown as { query: unknown }
      const originalConnect = runtime.connectNative
      const originalQuery = tabs.query
      target.__sesameTestRestore = () => {
        runtime.connectNative = originalConnect
        tabs.query = originalQuery
      }
      runtime.connectNative = () => {
        const messageListeners: Array<(message: unknown) => void> = []
        return {
          name: 'app.usesesame.browser',
          postMessage(request: { requestId?: string; version?: number }) {
            queueMicrotask(() => {
              messageListeners.forEach((listener) => listener({
                version: request?.version ?? 1,
                type: 'fill-unavailable',
                requestId: request?.requestId,
                reason: 'lookalike',
                lookalike: 'apple.example',
              }))
            })
          },
          disconnect() {},
          onMessage: {
            addListener: (callback: (message: unknown) => void) => { messageListeners.push(callback) },
            removeListener: () => {},
          },
          onDisconnect: {
            addListener: () => {},
            removeListener: () => {},
          },
        }
      }
      tabs.query = async () => [{ id: expectedTabId, url }]
    }, { tabId, url: fixtureUrl })
    await pairTestHost(worker)

    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Fill login', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Fill login', exact: true }).click()
      await expect.poll(
        async () => popup.evaluate(() => document.body.innerText),
        { timeout: 15000 },
      ).toMatch(/This may be a lookalike of apple\.example\. Nothing was filled\. Check the address bar\./)
    } finally {
      if (!popup.isClosed()) await popup.close()
      await worker.evaluate(() => {
        const target = globalThis as typeof globalThis & { __sesameTestRestore?: () => void }
        target.__sesameTestRestore?.()
        delete target.__sesameTestRestore
      })
    }
  }, 30000)

  it('fails closed when the fill port closes before an answer', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await worker.evaluate(({ tabId: expectedTabId, url }) => {
      const target = globalThis as typeof globalThis & { __sesameTestRestore?: () => void }
      const tabs = chrome.tabs as unknown as { query: unknown }
      const originalQuery = tabs.query
      target.__sesameTestRestore = () => { tabs.query = originalQuery }
      tabs.query = async () => [{ id: expectedTabId, url }]
    }, { tabId, url: fixtureUrl })
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await popup.evaluate(() => {
        const runtime = chrome.runtime as unknown as { connect: unknown }
        runtime.connect = () => {
          const disconnectListeners: Array<() => void> = []
          return {
            name: 'sesame:fill',
            postMessage() {
              queueMicrotask(() => disconnectListeners.forEach((listener) => listener()))
            },
            disconnect() {},
            onMessage: { addListener: () => {}, removeListener: () => {} },
            onDisconnect: {
              addListener: (callback: () => void) => { disconnectListeners.push(callback) },
              removeListener: () => {},
            },
          }
        }
      })
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Fill login', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Fill login', exact: true }).click()
      await expect.poll(
        async () => popup.evaluate(() => document.body.innerText),
        { timeout: 10000 },
      ).toContain('The fill was interrupted. Check the form, then try again.')
    } finally {
      if (!popup.isClosed()) await popup.close()
      await worker.evaluate(() => {
        const target = globalThis as typeof globalThis & { __sesameTestRestore?: () => void }
        target.__sesameTestRestore?.()
        delete target.__sesameTestRestore
      })
    }
  }, 30000)

  async function writeLogin(target: Page) {
    for (const phase of ['prepare', 'fill']) {
      const result = await callBridge(target, 'sesameFillLoginSurface', primaryOrigin, documentToken, phase === 'prepare' ? null : approved, phase)
      expect(result).toMatchObject({ ok: true, passwordFilled: true })
    }
  }

  it('clears login feedback on a real edit before or after a relayed confirmation', async () => {
    const current = await openFixture('/login')
    await current.locator('#password').focus()
    await current.locator('[id^="sesame-overlay-"]').waitFor()
    const success = { state: 'filled', usernameFilled: true, passwordFilled: true, matchKind: 'exact' }
    await writeLogin(current)
    expect(await callBridge(current, 'sesameShowFillStatus', success)).toBe(true)
    await current.locator('#password').dispatchEvent('input')
    expect(await confirmationMotion(current)).toMatchObject({ text: 'Filled!' })
    await current.keyboard.press('Backspace')
    expect(await confirmationMotion(current)).toMatchObject({ text: '', fade: [] })
    await writeLogin(current)
    await current.keyboard.press('Backspace')
    expect(await callBridge(current, 'sesameShowFillStatus', success)).toBe(false)
  })

  it('uses confirmation motion only for success and respects reduced motion', async () => {
    const current = await openFixture('/login')
    try {
      await current.emulateMedia({ reducedMotion: 'no-preference' })
      await current.locator('#username').focus()
      await current.locator('[id^="sesame-overlay-"]').waitFor()
      await injectBridge(current)
      const success = { state: 'filled', usernameFilled: true, passwordFilled: true, matchKind: 'exact' }
      await writeLogin(current)
      const delivered = await callBridge(current, 'sesameShowFillStatus', success)
      expect(await confirmationMotion(current)).toMatchObject({ text: 'Filled!' })
      expect(delivered).toBe(true)
      expect(await confirmationMotion(current)).toMatchObject({ text: 'Filled!', fade: [0, 1, 1, 0], check: expect.not.stringMatching(/^none$/) })
      expect(await callBridge(current, 'sesameShowFillStatus', { state: 'unavailable', code: 'lookalike-domain' })).toBe(true)
      expect(await confirmationMotion(current)).toMatchObject({ text: expect.stringContaining('Check the address bar'), fade: [], check: 'none', opacity: '1' })
      await current.emulateMedia({ reducedMotion: 'reduce' })
      expect(await callBridge(current, 'sesameShowFillStatus', success)).toBe(false)
      await writeLogin(current)
      expect(await callBridge(current, 'sesameShowFillStatus', success)).toBe(true)
      expect(await confirmationMotion(current)).toEqual({ text: 'Filled!', motions: [], fade: [], check: 'none', opacity: '1' })
      await current.locator('[id^="sesame-overlay-"]').waitFor({ state: 'hidden', timeout: 4000 })
      expect(await callBridge(current, 'sesameShowFillStatus', { state: 'unavailable', code: 'cancelled' })).toBe(false)
    } finally {
      await current.emulateMedia({ reducedMotion: null })
    }
  }, 15000)

  it('keeps the inline prompt beside a field between stacked controls in a tall form', async () => {
    await withArmedLoginOverlay(async (current) => {
      await current.addStyleTag({ content: `
        form { margin: 110px auto 0; width: 300px; height: 420px }
        form > * { box-sizing: border-box; display: block; width: 100%; margin: 0; height: 36px }
      ` })
      const field = current.locator('#username')
      const host = current.locator('[id^="sesame-overlay-"]')
      const bounds = (await field.boundingBox())!
      await expect.poll(async () => {
        const box = (await host.boundingBox())!
        return box.x >= bounds.x + bounds.width && box.x - bounds.x - bounds.width < 12
          && Math.abs(box.y + box.height / 2 - bounds.y - bounds.height / 2) < 2
      }, { timeout: 1500 }).toBe(true)
      await expectFillsAfterRecovery(current)
    })
  })

  it('keeps the inline prompt above a small link even when it moves under the prompt', async () => {
    const current = await openFreshFixture('/login')
    try {
      await current.setViewportSize({ width: 360, height: 640 })
      await current.addStyleTag({ content: `
        form { margin: 150px 0 0; height: 350px }
        form > * { display: block; margin: 0; box-sizing: border-box; width: 100%; height: 36px }
        h1, label { display: none }
        #password { margin-top: 85px }
      ` })
      const field = current.locator('#username')
      await field.focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      await host.waitFor()
      const bounds = (await field.boundingBox())!
      expect((await host.boundingBox())!.y).toBeGreaterThan(bounds.y + bounds.height)
      await current.evaluate(() => {
        const link = document.createElement('a')
        link.href = '#help'
        link.textContent = '?'
        link.style.cssText = 'position:fixed;left:42px;top:201px;width:14px;height:20px'
        document.body.append(link)
      })
      await expect.poll(async () => {
        const box = (await host.boundingBox())!
        return bounds.y - box.y - box.height
      }, { timeout: 1500 }).toBeCloseTo(5, 0)
      expect(await current.evaluate(() => document.elementFromPoint(49, 210)?.tagName)).toBe('A')
    } finally {
      await current.close()
    }
  })

  it('follows a moving form even when its size never changes', async () => {
    const current = await openFreshFixture('/login')
    try {
      await current.setViewportSize({ width: 900, height: 800 })
      await current.addStyleTag({ content: 'form { margin-top: 100px; transition: transform 300ms linear }' })
      const field = current.locator('#password')
      await field.focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      await host.waitFor({ timeout: 2000 })
      const start = (await host.boundingBox())!
      await current.locator('form').evaluate(async form => {
        form.style.transform = 'translateY(350px)'
        await Promise.all(form.getAnimations().map(animation => animation.finished))
      })
      await expect.poll(async () => Math.round((await host.boundingBox())!.y - start.y), { timeout: 1500 }).toBe(350)
      await current.keyboard.press('Escape')
      await current.locator('form').evaluate(form => { form.style.transform = '' })
      await host.waitFor({ state: 'hidden', timeout: 1500 })
    } finally {
      await current.close()
    }
  })

  it('tracks the inline prompt through a layout shift, nested scrolling and dismissal', async () => {
    const current = await openFreshFixture('/login')
    try {
      await current.addStyleTag({ content: `
        body { margin: 80px; width: 450px; height: 180px; overflow: auto }
        form { height: 130px; overflow: auto }
        form > * { display: block; margin: 0; width: 230px; height: 32px }
        h1, label { display: none }
        #password { margin-top: 350px }
      ` })
      await current.locator('#username').focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      await host.waitFor()
      await current.locator('form').evaluate(form => { form.style.marginLeft = '60px' })
      await expect.poll(async () => (await host.boundingBox())?.x, { timeout: 1500 }).toBe(140)
      await current.locator('form').evaluate(form => { form.scrollTop = 90 })
      await host.waitFor({ state: 'hidden', timeout: 1500 })
      await current.locator('form').evaluate(form => { form.scrollTop = 0 })
      await host.waitFor({ timeout: 1500 })
      await current.keyboard.press('Escape')
      await current.locator('form').evaluate(form => { form.style.marginLeft = '20px' })
      await host.waitFor({ state: 'hidden', timeout: 1500 })
    } finally {
      await current.close()
    }
  })

  it('moves the inline prompt clear of headings and alerts on a narrow page', async () => {
    const current = await openFreshFixture('/login')
    try {
      await current.setViewportSize({ width: 360, height: 640 })
      await current.addStyleTag({ content: `
        form { margin-top: 100px }
        form > * { box-sizing: border-box; display: block; width: 100%; margin: 0; height: 36px }
      ` })
      await current.locator('#username').focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      await host.waitFor()
      const heading = (await current.locator('h1').boundingBox())!
      await expect.poll(async () => {
        const box = (await host.boundingBox())!
        return box.y + box.height <= heading.y
      }, { timeout: 1500 }).toBe(true)
      await current.locator('#password').focus()
      await current.evaluate(() => {
        const error = document.createElement('span')
        error.role = 'alert'
        error.textContent = 'Check your email address'
        document.querySelector('form')!.append(error)
      })
      const alert = (await current.getByRole('alert').boundingBox())!
      await expect.poll(async () => (await host.boundingBox())?.y, { timeout: 1500 })
        .toBeGreaterThanOrEqual(alert.y + alert.height)
    } finally {
      await current.close()
    }
  })

  it.each(['visibility: hidden', 'visibility: collapse', 'opacity: 0', 'parent opacity'])('uses the space of an invisible control with %s until it returns', async hidden => {
    const current = await openFreshFixture('/login')
    try {
      await current.setViewportSize({ width: 360, height: 240 })
      await current.addStyleTag({ content: `
        form { width: 344px }
        form > * { box-sizing: border-box; display: block; width: 100%; margin: 0 }
        h1, label { display: none }
        #username, #signin { width: 100%; height: 80px }
        #password { height: 40px }
      ` })
      await current.locator('#signin').evaluate(button => {
        const wrapper = document.createElement('div')
        button.replaceWith(wrapper)
        wrapper.append(button)
      })
      await current.locator('#password').focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      await host.waitFor({ state: 'attached', timeout: 1500 })
      await host.waitFor({ state: 'hidden', timeout: 1500 })
      const control = current.locator(hidden === 'parent opacity' ? 'form > div' : '#signin')
      await control.evaluate((element, css) => { element.style.cssText = css }, hidden === 'parent opacity' ? 'opacity: 0' : hidden)
      await host.waitFor({ timeout: 1500 })
      const password = (await current.locator('#password').boundingBox())!
      expect((await host.boundingBox())!.y).toBeCloseTo(password.y + password.height + 5, 0)
      await control.evaluate(element => { element.style.cssText = 'opacity: 0.1' })
      await host.waitFor({ state: 'hidden', timeout: 1500 })
    } finally {
      await current.close()
    }
  })

  it('uses the free end of a field and hides the inline prompt only when no space remains', async () => {
    const current = await openFreshFixture('/login')
    try {
      await current.setViewportSize({ width: 360, height: 240 })
      await current.addStyleTag({ content: `
        form { width: 344px }
        form > * { box-sizing: border-box; display: block; width: 100%; margin: 0 }
        h1, label { display: none }
        #username, #signin { height: 80px }
        #password { height: 40px }
        #signin { width: 84px }
      ` })
      await current.locator('#password').focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      await host.waitFor({ timeout: 1500 })
      const prompt = (await host.boundingBox())!
      const button = (await current.locator('#signin').boundingBox())!
      expect(prompt.x).toBeGreaterThan(button.x + button.width)
      expect(prompt.y).toBeCloseTo(button.y + 5, 0)
      expect(prompt.x + prompt.width).toBeLessThanOrEqual(352)
      await current.locator('#signin').evaluate(button => { button.style.width = '100%' })
      await host.waitFor({ state: 'hidden', timeout: 1500 })
      expect(await computedStyle(current, 'BUTTON', 'visibility')).toBe('hidden')
      expect(await callBridge(current, 'sesameShowFillStatus', { state: 'unavailable', code: 'cancelled' })).toBe(false)
      await current.setViewportSize({ width: 900, height: 240 })
      await host.waitFor({ timeout: 1500 })
      expect((await host.boundingBox())!.x).toBeGreaterThan(352)
    } finally {
      await current.close()
    }
  })

  it('keeps the confirmation near a crowded sign-in form and clear of its controls', async () => {
    const current = await openFreshFixture('/login')
    try {
      await current.setViewportSize({ width: 320, height: 640 })
      await current.addStyleTag({ content: 'form > * { display:block; margin:0; width:100%; height:32px; box-sizing:border-box }' })
      await current.locator('#password').focus()
      const host = current.locator('[id^="sesame-overlay-"]')
      await host.waitFor()
      await writeLogin(current)
      expect(await callBridge(current, 'sesameShowFillStatus', { state: 'filled', matchKind: 'exact' })).toBe(true)
      expect(await computedStyle(current, 'BUTTON', 'pointer-events')).toBe('none')
      const notice = await host.boundingBox()
      const submit = await current.locator('#signin').boundingBox()
      expect(notice!.y).toBeGreaterThanOrEqual(submit!.y + submit!.height)
      expect(notice!.y - submit!.y - submit!.height).toBeLessThan(20)
      expect(notice!.x).toBeGreaterThanOrEqual(0)
      expect(notice!.x + notice!.width).toBeLessThanOrEqual(320)
      await current.keyboard.press('Backspace')
      await current.evaluate(() => document.body.append(document.createElement('span')))
      const prompt = await host.boundingBox()
      expect(prompt!.y).toBeGreaterThanOrEqual(submit!.y + submit!.height)
      expect(await current.locator('#signin').evaluate((button) => {
        const bounds = button.getBoundingClientRect()
        return document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2) === button
      })).toBe(true)
    } finally {
      await current.close()
    }
  })

  it('fills from the inline control on the page', async () => {
    const current = await openFixture('/login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await worker.evaluate(({ tabId: expectedTabId, url }) => {
      const target = globalThis as typeof globalThis & { __sesameTestRestore?: () => void }
      const tabs = chrome.tabs as unknown as { query: unknown }
      const originalQuery = tabs.query
      const previous = target.__sesameTestRestore
      target.__sesameTestRestore = () => {
        tabs.query = originalQuery
        previous?.()
      }
      tabs.query = async () => [{ id: expectedTabId, url }]
    }, { tabId, url: fixtureUrl })
    await mockNativeHostInWorker()
    try {
      const extensionId = new URL(worker.url()).host
      const warmup = await context.newPage()
      await warmup.goto(`chrome-extension://${extensionId}/popup.html`)
      await expect.poll(
        async () => warmup.evaluate(() => document.body.innerText),
        { timeout: 5000 },
      ).toMatch(/Connected/)
      await warmup.close()
      await current.addStyleTag({ content: '#username { display:block; margin-bottom:60px }' })
      await current.evaluate(() => (document.getElementById('username') as HTMLInputElement).focus())
      await expect.poll(
        async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
        { timeout: 10000 },
      ).toBe(true)
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      const trigger = await overlayButtonCenter(current)
      await mouseClickClosedShadowText(current, 'Fill with Sesame')
      await expect.poll(
        async () => current.evaluate(() => ({
          username: (document.getElementById('username') as HTMLInputElement).value,
          password: (document.getElementById('password') as HTMLInputElement).value,
        })),
        { timeout: 15000 },
      ).toEqual({ username: 'jamie@example.test', password: 'fictional-inline-pass' })
      const host = current.locator('[id^="sesame-overlay-"]')
      await expect.poll(() => host.evaluate((node) => getComputedStyle(node).pointerEvents), { timeout: 1200 }).toBe('none')
      expect(await confirmationMotion(current)).toMatchObject({ text: 'Filled!' })
      const notice = await host.boundingBox()
      expect(Math.abs(notice!.x + notice!.width / 2 - trigger.x)).toBeLessThan(6)
      expect(Math.abs(notice!.y + notice!.height / 2 - trigger.y)).toBeLessThan(12)
      await host.waitFor({ state: 'hidden', timeout: 4000 })
      await current.evaluate(() => document.body.append(document.createElement('span')))
      expect(await host.isVisible()).toBe(false)
    } finally {
      await restoreWorkerMocks()
    }
  }, 30000)

  it('fills a one-time code without touching storage or the clipboard', async () => {
    const code = '287082'
    const sentinel = 'fictional-clipboard-sentinel'
    const current = await openFixture('/one-time-code')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: primaryOrigin })
    await current.evaluate(async (value) => { await navigator.clipboard.writeText(value) }, sentinel)
    try {
      await current.evaluate(() => (document.getElementById('code') as HTMLInputElement).focus())
      await expect.poll(
        async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
        { timeout: 10000 },
      ).toBe(true)
      await waitForReleaseEnabled(current, 'Fill code')
      await mouseClickClosedShadowText(current, 'Fill code')
      await expect.poll(
        async () => current.evaluate(() => (document.getElementById('code') as HTMLInputElement).value),
        { timeout: 15000 },
      ).toBe(code)
      const storage = await worker.evaluate(async () => chrome.storage.local.get(null))
      expect(Object.keys(storage).filter((key) => key !== 'inlineSettingsV1')).toEqual([])
      expect(JSON.stringify(storage)).not.toContain(code)
      const clipboard = await current.evaluate(async () => navigator.clipboard.readText())
      expect(clipboard).toBe(sentinel)
      expect(clipboard).not.toContain(code)
    } finally {
      await restoreWorkerMocks()
    }
  }, 30000)

  it('fills a one-time code from the popup without touching storage', async () => {
    const code = '287082'
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/one-time-code')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Fill code', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Fill code', exact: true }).click()
      await expect.poll(
        async () => popup.evaluate(() => document.body.innerText),
        { timeout: 10000 },
      ).toMatch(/Code filled\. About 18 seconds remain\./)
      await expect.poll(
        async () => current.evaluate(() => (document.getElementById('code') as HTMLInputElement).value),
        { timeout: 15000 },
      ).toBe(code)
      const storage = await worker.evaluate(async () => chrome.storage.local.get(null))
      expect(Object.keys(storage).filter((key) => key !== 'inlineSettingsV1')).toEqual([])
      expect(JSON.stringify(storage)).not.toContain(code)
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
    }
  }, 30000)

  it('fills a one-time code inside nested open shadow roots', async () => {
    const code = '287082'
    const current = await openFixture('/shadow-one-time-code')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    try {
      await current.evaluate(() => {
        const outer = document.getElementById('code-host')?.shadowRoot
        const inner = outer?.querySelector('div')?.shadowRoot
        ;(inner?.querySelector('#shadow-code') as HTMLInputElement | null)?.focus()
      })
      await expect.poll(
        async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
        { timeout: 10000 },
      ).toBe(true)
      await waitForReleaseEnabled(current, 'Fill code')
      await mouseClickClosedShadowText(current, 'Fill code')
      await expect.poll(
        async () => current.evaluate(() => {
          const outer = document.getElementById('code-host')?.shadowRoot
          const inner = outer?.querySelector('div')?.shadowRoot
          return (inner?.querySelector('#shadow-code') as HTMLInputElement | null)?.value ?? ''
        }),
        { timeout: 15000 },
      ).toBe(code)
    } finally {
      await restoreWorkerMocks()
    }
  }, 30000)

  it('shows one brief confirmation in the popup after an inline fill', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    let popup: Page | undefined
    try {
      const warmup = await context.newPage()
      await warmup.goto(`chrome-extension://${extensionId}/popup.html`)
      await expect.poll(
        async () => warmup.evaluate(() => document.body.innerText),
        { timeout: 5000 },
      ).toMatch(/Connected/)
      await warmup.close()
      await current.evaluate(() => (document.getElementById('username') as HTMLInputElement).focus())
      await expect.poll(
        async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
        { timeout: 10000 },
      ).toBe(true)
      await waitForReleaseEnabled(current, 'Fill with Sesame')
      await mouseClickClosedShadowText(current, 'Fill with Sesame')
      await expect.poll(
        async () => current.evaluate(() => (document.getElementById('password') as HTMLInputElement).value),
        { timeout: 15000 },
      ).toBe('fictional-inline-pass')
      popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
      await recheckPopup(popup)
      await expect.poll(
        async () => popup!.evaluate(() => document.body.innerText),
        { timeout: 10000 },
      ).toMatch(/Filled!/)
      expect(await popup.locator('.fill-feedback').innerText()).toBe('Filled!')
      expect((await popup.locator('main').innerText()).split(new URL(fixtureUrl).hostname)).toHaveLength(2)
    } finally {
      if (popup && !popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
    }
  }, 30000)

  it.each([
    { matchKind: 'wwwAlias' as const, explanation: /Filled using a www match/ },
    { matchKind: 'site' as const, explanation: /Filled using the whole site rule/ },
  ])('shows the $matchKind explanation in the popup after a fill', async ({ matchKind, explanation }) => {
    const extensionId = new URL(worker.url()).host
    const current = await openFixture('/login')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker(matchKind)
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Fill login', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Fill login', exact: true }).click()
      await expect.poll(
        async () => popup.evaluate(() => document.body.innerText),
        { timeout: 15000 },
      ).toMatch(explanation)
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
    }
  }, 30000)

  it('keeps every sign-up control in reading order inside the prompt', async () => {
    const current = await openFreshFixture('/registration')
    await current.evaluate(() => (document.getElementById('password') as HTMLInputElement).focus())
    await waitForReleaseEnabled(current, 'Create password with Sesame')
    await writeClosedShadowText(current, 'Create password with Sesame', 'Open Sesame and create password')
    const boxes = await promptControlBoxes(current)
    expect(boxes.map(({ name }) => name)).toEqual(['BUTTON', 'BUTTON', 'SELECT', 'BUTTON'])
    const [create, close, format, identity] = boxes
    expect(close.left).toBeGreaterThan(create.right)
    expect(Math.abs((close.top + close.bottom) - (create.top + create.bottom))).toBeLessThan(4)
    expect(format.top).toBeGreaterThan(create.bottom)
    expect(Math.abs(identity.top - format.top)).toBeLessThan(1)
    expect(identity.left).toBeGreaterThan(format.right)
  }, 30000)

  it('creates a password at the format chosen from the inline control', async () => {
    const current = await openFreshFixture('/registration')
    await current.evaluate(() => (document.getElementById('password') as HTMLInputElement).focus())
    await expect.poll(
      async () => current.evaluate(() => document.querySelector('[id^="sesame-overlay-"]') !== null),
      { timeout: 10000 },
    ).toBe(true)

    await clickClosedShadowNode(current, 'SELECT')
    await expect.poll(
      async () => closedShadowPickerOpen(current, 'SELECT'),
      { timeout: 5000 },
    ).toBe(true)
    await current.keyboard.press('Escape')
    await expect.poll(
      async () => closedShadowPickerOpen(current, 'SELECT'),
      { timeout: 5000 },
    ).toBe(false)
    await expect.poll(
      async () => closedShadowFocused(current, 'SELECT'),
      { timeout: 5000 },
    ).toBe(true)
    await current.keyboard.press('ArrowDown')
    await current.keyboard.press('ArrowDown')
    await current.keyboard.press('ArrowDown')
    await expect.poll(
      async () => closedShadowValue(current, 'SELECT'),
      { timeout: 5000 },
    ).toBe('characters:32')

    const tabId = await findTabId(current.url())
    await overrideWorkerTab(tabId, current.url())
    await mockNativeHostInWorker()
    try {
      await waitForReleaseEnabled(current, 'Create password with Sesame')
      await clickClosedShadowNode(current, 'BUTTON')
      await expect.poll(
        async () => current.evaluate(() => (document.getElementById('password') as HTMLInputElement).value),
        { timeout: 10000 },
      ).toBe('fictional-desktop-pass-1')
      expect((await generatedRequests())[0]).toMatchObject({ type: 'create', style: 'characters', size: 32 })
    } finally {
      await restoreWorkerMocks()
    }
    const values = await current.evaluate(() => ({
      password: (document.getElementById('password') as HTMLInputElement).value,
      confirm: (document.getElementById('confirm') as HTMLInputElement).value,
    }))
    expect(values.confirm).toBe(values.password)
    await expect.poll(
      async () => current.evaluate(() => {
        const host = document.querySelector('[id^="sesame-overlay-"]') as HTMLElement | null
        return host !== null && getComputedStyle(host).display === 'block'
      }),
      { timeout: 5000 },
    ).toBe(true)

    const stored = await worker.evaluate(async () => chrome.storage.local.get(null))
    expect(JSON.stringify(stored)).not.toContain(values.password)
    expect(Object.keys(stored).filter((key) => key !== 'inlineSettingsV1')).toEqual([])
    await current.close()
  }, 30000)

  it.each([
    ['clicks after changing the length', async (current: Page) => {
      await clickClosedShadowNode(current, 'SELECT')
      await current.keyboard.press('Escape')
      await expect.poll(() => closedShadowFocused(current, 'SELECT'), { timeout: 5000 }).toBe(true)
      await waitForReleaseEnabled(current, 'Create password with Sesame')
      await clickClosedShadowNode(current, 'BUTTON')
    }],
    ['uses the keyboard', async (current: Page) => {
      await focusClosedShadowText(current, 'Create password with Sesame')
      await waitForReleaseEnabled(current, 'Create password with Sesame')
      await current.keyboard.press('Enter')
    }],
  ])('keeps the prompt open until the desktop answers when a person %s', async (_, create) => {
    const current = await openFreshFixture('/registration')
    await overrideWorkerTab(await findTabId(current.url()), current.url())
    await mockNativeHostInWorker()
    try {
      await holdDesktopAnswers()
      await current.evaluate(() => (document.getElementById('password') as HTMLInputElement).focus())
      await waitForReleaseEnabled(current, 'Create password with Sesame')
      await create(current)
      await expect.poll(heldRequests, { timeout: 5000 }).toBe(1)
      await current.waitForTimeout(400)
      expect(await promptDisplayed(current)).toBe(true)

      await letDesktopAnswer()
      await expect.poll(
        async () => current.evaluate(() => (document.getElementById('password') as HTMLInputElement).value),
        { timeout: 5000 },
      ).toBe('fictional-desktop-pass-1')
      await current.waitForTimeout(400)
      expect(await promptDisplayed(current)).toBe(true)
    } finally {
      await restoreWorkerMocks()
      await current.close()
    }
  }, 30000)

  it('creates a sign-up login in the desktop and confirms it after the worker restarts', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFreshFixture('/registration')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    let popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Create password', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Create password', exact: true }).click()
      await expect.poll(
        async () => popup.getByRole('button', { name: 'The site accepted it', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      expect(await current.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].map((input) => input.value)))
        .toEqual(['fictional-desktop-pass-1', 'fictional-desktop-pass-1'])
      expect((await popup.locator('main').innerText()).match(/Submit the form/g)).toHaveLength(1)
      const before = await generatedRequests()
      expect(before.map((request) => request.type)).toEqual(['create', 'pending'])
      expect(before.every((request) => !('password' in request))).toBe(true)
      expect(before[1]).toMatchObject({ action: 'filled', handle: 'fictional-handle-for-examples-only-AAAAAAAA' })
      expect(await sessionStorageText()).not.toContain('fictional-desktop-pass-1')
      expect(JSON.stringify(await worker.evaluate(async () => chrome.storage.local.get(null)))).not.toContain('fictional-desktop-pass-1')
      expect(await countNativeSaves()).toBe(0)
      await popup.close()

      const stoppedWorker = worker
      await restartWorker(current)
      popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
      const answering = async () => {
        for (const candidate of context.serviceWorkers()) {
          if (!candidate.url().includes(extensionId)) continue
          const alive = await Promise.race([
            candidate.evaluate(() => true).catch(() => false),
            new Promise((resolve) => setTimeout(() => resolve(false), 500)),
          ])
          if (alive === true) return candidate
        }
        return undefined
      }
      await expect.poll(async () => (await answering()) !== undefined, { timeout: 15000 }).toBe(true)
      worker = (await answering()) ?? stoppedWorker
      await overrideWorkerTab(tabId, fixtureUrl)
      await mockNativeHostInWorker()
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'The site accepted it', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'The site accepted it', exact: true }).click()
      await expect.poll(
        async () => popup.evaluate(() => document.body.innerText),
        { timeout: 15000 },
      ).toMatch(/Sesame kept the new login/)
      const after = await generatedRequests()
      expect(after).toHaveLength(1)
      expect(after[0]).toMatchObject({ type: 'pending', action: 'accepted', origin: primaryOrigin, handle: 'fictional-handle-for-examples-only-AAAAAAAA' })
      expect('password' in after[0]).toBe(false)
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
      if (!current.isClosed()) await current.close()
    }
  }, 60000)

  it('fills a password-change form with the desktop password and keeps only a handle', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFreshFixture('/password-change')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Change password', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Change password', exact: true }).click()
      await expect.poll(
        async () => current.evaluate(() => ({
          current: (document.getElementById('current') as HTMLInputElement).value,
          next: (document.getElementById('new') as HTMLInputElement).value,
          confirm: (document.getElementById('confirm') as HTMLInputElement).value,
        })),
        { timeout: 15000 },
      ).toEqual({ current: 'fictional-inline-pass', next: 'fictional-desktop-pass-1', confirm: 'fictional-desktop-pass-1' })
      expect(await popup.locator('code').count()).toBe(0)
      expect(await popup.evaluate(() => document.body.innerText)).not.toContain('fictional-desktop-pass-1')
      expect(await sessionStorageText()).not.toMatch(/fictional-(desktop|inline)-pass/)
      const requests = await generatedRequests()
      expect(requests.map((request) => `${request.type}:${String(request.action ?? '')}`)).toEqual(['change:', 'pending:filled'])
      expect(requests.every((request) => !('password' in request))).toBe(true)
      expect(await countNativeFills()).toBe(0)
      expect(await countNativeSaves()).toBe(0)
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
      if (!current.isClosed()) await current.close()
    }
  }, 30000)

  it('does not read or save when the registration form is submitted', async () => {
    const extensionId = new URL(worker.url()).host
    const current = await openFreshFixture('/registration')
    const fixtureUrl = current.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    await mockNativeHostInWorker()
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Create password', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await popup.getByRole('button', { name: 'Create password', exact: true }).click()
      await expect.poll(
        async () => popup.getByRole('button', { name: 'The site accepted it', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      await current.evaluate(() => (document.getElementById('signup-form') as HTMLFormElement).requestSubmit())
      await expect.poll(
        async () => new URL(current.url()).pathname,
        { timeout: 5000 },
      ).toBe('/signup')
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(await countNativeSaves()).toBe(0)
      expect((await generatedRequests()).filter((request) => request.action === 'accepted')).toEqual([])
    } finally {
      if (!popup.isClosed()) await popup.close()
      await restoreWorkerMocks()
      if (!current.isClosed()) await current.close()
    }
  }, 30000)

  it('does not offer a save before a Sesame fill', async () => {
    const extensionId = new URL(worker.url()).host
    const fresh = await context.newPage()
    await fresh.goto(`${primaryOrigin}/registration`)
    await injectBridge(fresh)
    const fixtureUrl = fresh.url()
    const tabId = await findTabId(fixtureUrl)
    expect(tabId).toBeGreaterThan(0)
    await overrideWorkerTab(tabId, fixtureUrl)
    const popup = await openReadyPopup(extensionId, tabId, fixtureUrl)
    try {
      await recheckPopup(popup)
      await expect.poll(
        async () => popup.getByRole('button', { name: 'Create password', exact: true }).isVisible(),
        { timeout: 10000 },
      ).toBe(true)
      expect(await popup.getByRole('button', { name: 'Save this login', exact: true }).count()).toBe(0)
    } finally {
      if (!popup.isClosed()) await popup.close()
      if (!fresh.isClosed()) await fresh.close()
      await restoreWorkerMocks()
    }
  }, 30000)

  it('refuses pending password actions from a page context', async () => {
    const fresh = await context.newPage()
    try {
      await fresh.goto(`${primaryOrigin}/password-change`)
      await injectBridge(fresh)
      const tabId = await findTabId(fresh.url())
      expect(tabId).toBeGreaterThan(0)
      await worker.evaluate(async ({ tabId: expectedTabId, origin }) => {
        await chrome.storage.session.set({ [`sesame:pending:${expectedTabId}`]: { handle: 'fictional-handle-for-examples-only-AAAAAAAA', origin, kind: 'change', createdAt: Date.now() } })
      }, { tabId, origin: primaryOrigin })
      const responses = await worker.evaluate(async ({ tabId: expectedTabId }) => {
        const [injection] = await chrome.scripting.executeScript({
          target: { tabId: expectedTabId },
          func: async (tab) => [
            await chrome.runtime.sendMessage({ type: 'sesame:pending-state', tabId: tab }),
            await chrome.runtime.sendMessage({ type: 'sesame:pending-accept', tabId: tab }),
            await chrome.runtime.sendMessage({ type: 'sesame:save-held', tabId: tab }).catch(() => null),
          ],
          args: [expectedTabId],
        })
        return injection?.result ?? null
      }, { tabId })
      expect(responses).toEqual([{ pending: null }, { code: 'pending-not-found' }, null])
      const readable = await fresh.evaluate(() => typeof (globalThis as { chrome?: { storage?: unknown } }).chrome?.storage)
      expect(readable).toBe('undefined')
      await worker.evaluate(async ({ tabId: expectedTabId }) => chrome.storage.session.remove(`sesame:pending:${expectedTabId}`), { tabId })
    } finally {
      if (!fresh.isClosed()) await fresh.close()
    }
  }, 15000)

  it('refuses to arm a save session from a page context', async () => {
    const fresh = await context.newPage()
    try {
      await fresh.goto(`${primaryOrigin}/registration?arm-check=${Date.now()}`)
      await injectBridge(fresh)
      const tabId = await findTabId(fresh.url())
      expect(tabId).toBeGreaterThan(0)
      const armed = await worker.evaluate(async ({ tabId: expectedTabId, origin }) => {
        const [injection] = await chrome.scripting.executeScript({
          target: { tabId: expectedTabId },
          func: (tab, claimedOrigin) => chrome.runtime.sendMessage({ type: 'sesame:arm-save', tabId: tab, origin: claimedOrigin }),
          args: [expectedTabId, origin],
        })
        return injection?.result ?? null
      }, { tabId, origin: primaryOrigin })
      expect(armed).toEqual({ armed: false })
      const state = await worker.evaluate(async ({ tabId: expectedTabId }) => {
        const [injection] = await chrome.scripting.executeScript({
          target: { tabId: expectedTabId },
          func: (tab) => chrome.runtime.sendMessage({ type: 'sesame:save-state', tabId: tab }),
          args: [expectedTabId],
        })
        return injection?.result ?? null
      }, { tabId })
      expect(state).toEqual({ armed: false })
    } finally {
      if (!fresh.isClosed()) await fresh.close()
    }
  }, 15000)

  it.skipIf(!nativeHostRegistered)('answers through the registered native host', async () => {
    await useRegisteredNativeHost()
    const extensionId = new URL(worker.url()).host
    const popup = await context.newPage()
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    try {
      await inspectProfile(popup, true)
      const status = await popup.evaluate(async () => {
        const requestId = crypto.randomUUID()
        const reply = await chrome.runtime.sendNativeMessage('app.usesesame.browser', {
          type: 'capabilities', version: 9, requestId,
        })
        return { matched: reply.requestId === requestId, installed: reply.installed, available: reply.desktopAvailable, locked: reply.locked }
      })
      expect(status).toMatchObject({ matched: true, installed: true })
      expect(typeof status.available).toBe('boolean')
      if (nativeHostExpectsDesktop) expect(status.available).toBe(true)
      const result = await popup.evaluate(async () => chrome.runtime.sendMessage({ type: 'sesame:connect', force: true }))
      expect(result?.state).not.toBe('ready')
      expect(result?.diagnostic?.code).toBe(!status.available ? 'desktop-unavailable' : status.locked ? 'pairing-locked' : 'pairing-required')
    } finally {
      if (!popup.isClosed()) await popup.close()
    }
  }, 30000)

  it.skipIf(!manualNativeFill)('saves and fills a disposable login through the registered native host', async () => {
    await useRegisteredNativeHost()
    const extensionId = new URL(worker.url()).host
    const options = await context.newPage()
    try {
      await options.goto(`chrome-extension://${extensionId}/options.html`)
      await options.bringToFront()
      await options.getByRole('button', { name: 'Codes match' }).waitFor({ timeout: 240000 })
      await waitForPairedProfile(options, 120000)
      worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 })
    } finally {
      await options.close()
    }
    const fixture = await openFixture('/registration')
    await fixture.fill('#email', 'jamie@example.test')
    const registrationUrl = fixture.url()
    const registrationTabId = await findTabId(registrationUrl)
    expect(registrationTabId).toBeGreaterThan(0)
    await overrideWorkerTab(registrationTabId, registrationUrl)
    const savePopup = await openInstalledPopup(extensionId, registrationTabId, registrationUrl)
    let generated = ''
    try {
      await recheckPopup(savePopup)
      await expect.poll(
        async () => savePopup.getByRole('button', { name: 'Create password', exact: true }).isVisible(),
        { timeout: 30000 },
      ).toBe(true)
      await savePopup.getByRole('button', { name: 'Create password', exact: true }).click()
      generated = await savePopup.locator('.generated-password code').innerText()
      expect(generated.length).toBeGreaterThan(0)
      await savePopup.getByRole('button', { name: 'Save this login', exact: true }).click()
      await expect.poll(
        async () => savePopup.evaluate(() => document.body.innerText),
        { timeout: 300000 },
      ).toMatch(/Login saved in Sesame/)
    } finally {
      if (!savePopup.isClosed()) await savePopup.close()
      await restoreWorkerMocks()
    }

    await fixture.goto(`${primaryOrigin}/login`)
    await injectBridge(fixture)
    const loginUrl = fixture.url()
    const loginTabId = await findTabId(loginUrl)
    expect(loginTabId).toBeGreaterThan(0)
    await overrideWorkerTab(loginTabId, loginUrl)
    const fillPopup = await openInstalledPopup(extensionId, loginTabId, loginUrl)
    try {
      await recheckPopup(fillPopup)
      await expect.poll(
        async () => fillPopup.getByRole('button', { name: 'Fill login', exact: true }).isVisible(),
        { timeout: 30000 },
      ).toBe(true)
      await fillPopup.getByRole('button', { name: 'Fill login', exact: true }).click()
      await expect.poll(
        async () => fixture.evaluate(() => (document.getElementById('username') as HTMLInputElement).value),
        { timeout: 300000 },
      ).toBe('jamie@example.test')
      expect(await fixture.evaluate(() => (document.getElementById('password') as HTMLInputElement).value)).toBe(generated)
    } finally {
      if (!fillPopup.isClosed()) await fillPopup.close()
      await restoreWorkerMocks()
    }
  }, 1200000)
})
