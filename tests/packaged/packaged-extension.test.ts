import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type BrowserContext, type Page, type Worker } from 'playwright-core'
import { PAIRED_PROTOCOL_VERSION } from '../../src/protocol/native'
import { findChromiumExecutable } from '../support/chromium-executable'

const root = resolve(import.meta.dirname, '..', '..')
const packagesDirectory = resolve(root, process.env.SESAME_PACKAGED_TEST_DIRECTORY ?? 'store-packages')

interface PackageRecord {
  packages: { browser: string; filename: string; channel: string; extensionId: string; sha256: string }[]
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

let temporaryRoot = ''
let unpackedDirectory = ''
let zipManifestText = ''
let expectedExtensionId = ''
let context!: BrowserContext
let worker!: Worker
let extensionId = ''
const consoleErrors: string[] = []

function describeMessage(source: string, text: string): string {
  return `${source}: ${text}`
}

async function openExtensionPage(name: string): Promise<{ page: Page; errors: string[] }> {
  const errors: string[] = []
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(describeMessage(name, message.text()))
  })
  page.on('pageerror', (error) => errors.push(describeMessage(name, error.message)))
  page.on('requestfailed', (request) => errors.push(describeMessage(name, `request failed: ${request.url()}`)))
  const response = await page.goto(`chrome-extension://${extensionId}/${name}.html`)
  expect(response?.ok(), `${name}.html loads from the packaged extension`).toBe(true)
  await page.locator('main').waitFor({ timeout: 10000 })
  await page.evaluate(() => document.fonts.ready)
  await page.keyboard.press('Tab')
  const outline = await page.locator(':focus-visible').first().evaluate((element) => {
    const style = getComputedStyle(element)
    const ring = style.getPropertyValue('--focus-ring').trim()
    return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor, ring }
  }, undefined, { timeout: 2000 })
  expect(outline).toMatchObject({ width: '2px', style: 'solid' })
  expect(outline.ring).toMatch(/^#[a-f\d]{6}$/i)
  const rgb = [1, 3, 5].map((index) => parseInt(outline.ring.slice(index, index + 2), 16))
  expect(outline.color).toBe(`rgb(${rgb.join(', ')})`)
  return { page, errors }
}

function launchProfile(profile: string, directory: string) {
  return chromium.launchPersistentContext(profile, {
    executablePath: findChromiumExecutable(),
    args: [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--disable-extensions-except=${directory}`,
      `--load-extension=${directory}`,
    ],
  })
}

beforeAll(async () => {
  const version = readJson<{ version: string }>(join(root, 'package.json')).version
  const filename = `sesame-extension-${version}-chromium.zip`
  const zipPath = join(packagesDirectory, filename)
  if (!existsSync(zipPath)) {
    throw new Error(`${zipPath} is missing: run npm run release:check or npm run package:stores first`)
  }

  const record = readJson<PackageRecord>(join(packagesDirectory, 'store-release.json'))
  const entry = record.packages.find((candidate) => candidate.filename === filename)
  if (!entry || entry.channel !== 'download' || entry.browser !== 'chromium') {
    throw new Error(`store-release.json does not list ${filename} as the Chromium download`)
  }
  const digest = createHash('sha256').update(readFileSync(zipPath)).digest('hex')
  if (digest !== entry.sha256) throw new Error(`${filename} is not the package that store-release.json records`)
  expectedExtensionId = entry.extensionId

  temporaryRoot = mkdtempSync(join(tmpdir(), 'sesame-packaged-extension-'))
  unpackedDirectory = join(temporaryRoot, 'unpacked')
  mkdirSync(unpackedDirectory)
  execFileSync('unzip', ['-q', zipPath, '-d', unpackedDirectory])
  zipManifestText = execFileSync('unzip', ['-p', zipPath, 'manifest.json'], { encoding: 'utf8' })

  context = await launchProfile(join(temporaryRoot, 'profile'), unpackedDirectory)
  context.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(describeMessage('context', message.text()))
  })
  context.on('weberror', (error) => consoleErrors.push(describeMessage('context', error.error().message)))
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => {
    throw new Error('the service worker did not start from the unzipped package')
  })
  extensionId = new URL(worker.url()).host
}, 60000)

afterAll(async () => {
  await context?.close()
  if (temporaryRoot) rmSync(temporaryRoot, { recursive: true, force: true })
})

describe('the Chromium package that ships', () => {
  it('records the paired protocol and supported hosts in the release artifact', () => {
    const contract = readJson<{ compatibility: unknown }>(join(root, 'contracts', 'browser', `v${PAIRED_PROTOCOL_VERSION}`, 'contract.json'))
    expect(readJson<PackageRecord>(join(packagesDirectory, 'store-release.json'))).toMatchObject({
      protocolVersion: PAIRED_PROTOCOL_VERSION,
      hostCompatibility: contract.compatibility,
    })
  })

  it.each(['chrome', 'edge', 'firefox', 'chromium'])('checks the actual %s archive against its shipping manifest', (browser) => {
    const { version } = readJson<{ version: string }>(join(root, 'package.json'))
    const filename = `sesame-extension-${version}-${browser}.zip`
    const zip = join(packagesDirectory, filename)
    const record = readJson<PackageRecord>(join(packagesDirectory, 'store-release.json'))
    const entry = record.packages.find((candidate) => candidate.browser === browser)
    expect(entry).toMatchObject({
      filename,
      channel: browser === 'chromium' ? 'download' : 'store',
      sha256: createHash('sha256').update(readFileSync(zip)).digest('hex'),
    })
    const source = browser === 'chromium' ? 'chrome' : browser
    const expected = readJson<chrome.runtime.ManifestV3>(join(root, 'manifests', `${source}.json`))
    if (browser === 'chrome' || browser === 'edge') delete expected.key
    if (browser === 'chromium') {
      expected.background = { ...expected.background, service_worker: `background-${version}.js` }
      const store = join(packagesDirectory, `sesame-extension-${version}-chrome.zip`)
      const storeWorker = execFileSync('unzip', ['-p', store, 'background.js'])
      expect(readFileSync(join(unpackedDirectory, `background-${version}.js`)).equals(storeWorker)).toBe(true)
      expect(existsSync(join(unpackedDirectory, 'background.js'))).toBe(false)
    }
    const manifest = JSON.parse(execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' }))
    expect(manifest).toEqual(expected)
    expect(manifest.version).toBe(version)
  })

  it('starts the service worker from the unzipped package', () => {
    const { version } = readJson<{ version: string }>(join(root, 'package.json'))
    expect(worker.url()).toBe(`chrome-extension://${extensionId}/background-${version}.js`)
    expect(extensionId).toBe(expectedExtensionId)
  })

  it.each(['background.js', 'background-0.0.1.js'])('replaces %s when the same profile reopens the updated folder', async (previous) => {
    const directory = join(temporaryRoot, 'upgrade-' + previous)
    const profile = join(temporaryRoot, 'profile-' + previous)
    const { key, name, version } = JSON.parse(zipManifestText)
    mkdirSync(directory)
    writeFileSync(join(directory, 'manifest.json'), JSON.stringify({
      manifest_version: 3, name, key, version: '0.0.1',
      background: { type: 'module', service_worker: previous },
    }))
    writeFileSync(join(directory, previous), 'globalThis.previousWorker = true; chrome.runtime.onStartup.addListener(() => {})')

    async function inspectWorker() {
      const session = await launchProfile(profile, directory)
      try {
        const active = session.serviceWorkers()[0] ?? await session.waitForEvent('serviceworker', { timeout: 15000 })
        return await active.evaluate(() => ({
          id: chrome.runtime.id,
          version: chrome.runtime.getManifest().version,
          previous: 'previousWorker' in globalThis,
        }))
      } finally {
        await session.close()
      }
    }

    expect(await inspectWorker()).toEqual({ id: expectedExtensionId, version: '0.0.1', previous: true })
    rmSync(directory, { recursive: true })
    execFileSync('unzip', ['-q', join(packagesDirectory, `sesame-extension-${version}-chromium.zip`), '-d', directory])
    expect(await inspectWorker()).toEqual({ id: expectedExtensionId, version, previous: false })
  }, 60000)

  it('loads the manifest that is in the zip, without the test key or extra host permissions', async () => {
    const zipManifest = JSON.parse(zipManifestText) as Record<string, unknown>
    const loaded = await worker.evaluate(() => chrome.runtime.getManifest()) as Record<string, unknown>
    expect(loaded).toEqual(zipManifest)

    const shipping = readJson<Record<string, unknown>>(join(root, 'manifests', 'chrome.json'))
    const testKey = readFileSync(join(root, 'manifests', 'integration-public-key.txt'), 'utf8').trim()
    expect(loaded.key).toBe(shipping.key)
    expect(loaded.key).not.toBe(testKey)
    expect(loaded).not.toHaveProperty('host_permissions')
    expect(loaded.permissions).toEqual(shipping.permissions)
    expect(loaded.optional_host_permissions).toEqual(shipping.optional_host_permissions)
  })

  it.each(['popup', 'options', 'onboarding'])('opens %s with working controls and protected help links', async (name) => {
    const { page, errors } = await openExtensionPage(name)
    try {
      if (name === 'popup') {
        await expect.poll(() => page.getByRole('button', { name: 'Check desktop connection and page again' }).isEnabled()).toBe(true)
      } else if (name === 'options') {
        await page.getByRole('button', { name: 'Check again' }).waitFor()
        await page.getByRole('button', { name: 'Pair with desktop' }).waitFor()
      } else {
        await expect.poll(() => page.locator('h1').innerText()).not.toBe('Setting up Sesame')
      }
      const links = await page.getByRole('link').evaluateAll((anchors) => anchors.map((node) => {
        const link = node as HTMLAnchorElement
        return { href: link.href, target: link.target, rel: [...link.relList], label: link.innerText.trim() }
      }))
      for (const link of links) {
        expect(link.target).toBe('_blank')
        expect(link.rel).toEqual(expect.arrayContaining(['noopener', 'noreferrer']))
        expect(link.label).not.toBe('')
      }
      const urls = links.map((link) => link.href)
      expect(urls).toContain('https://usesesame.app/support')
      expect(urls).toContain('https://usesesame.app/privacy')
      if (name === 'options') {
        expect(urls).toEqual(expect.arrayContaining([
          'https://usesesame.app/', 'https://usesesame.app/security',
          'https://github.com/usesesame/sesame-browser-extension',
          'https://github.com/usesesame/sesame-browser-extension/issues',
          `chrome-extension://${extensionId}/onboarding.html`,
        ]))
        expect(await page.getByRole('listitem').filter({ hasText: 'Report a bug' }).innerText()).toContain('Never post passwords')
      }
      expect(errors).toEqual([])
    } finally {
      await page.close()
    }
  }, 15000)

  it('logs no console error anywhere in the extension', () => {
    expect(consoleErrors).toEqual([])
  })
})
