import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8')

const PINNED_ID = JSON.parse(read('contracts', 'native-host.json')).official_extension_id
const PERMISSIONS = ['activeTab', 'contextMenus', 'nativeMessaging', 'scripting', 'storage']

function idFor(publicKeyBase64) {
  const digest = createHash('sha256').update(Buffer.from(publicKeyBase64, 'base64')).digest().subarray(0, 16)
  return [...digest].map((byte) => 'abcdefghijklmnop'[byte >> 4] + 'abcdefghijklmnop'[byte & 0x0f]).join('')
}

test('the integration build uses a development identity the native host does not allow', () => {
  const integrationKey = read('manifests', 'integration-public-key.txt').trim()
  assert.notEqual(idFor(integrationKey), PINNED_ID, 'the integration build reuses the shipping identity')
})

test('the shipping extension pins its identity and a minimal permission set', () => {
  for (const browser of ['chrome', 'edge']) {
    const manifest = JSON.parse(read('manifests', `${browser}.json`))
    assert.ok(manifest.key, `${browser} manifest has no pinned extension key`)
    assert.equal(idFor(manifest.key), PINNED_ID, `${browser} manifest no longer derives the pinned extension id`)
    assert.equal(manifest.manifest_version, 3)
    assert.equal(manifest.background?.type, 'module')
    assert.deepEqual([...manifest.permissions].sort(), [...PERMISSIONS].sort(), `${browser} manifest permissions drifted from the minimal set`)
    assert.deepEqual(manifest.optional_host_permissions, ['https://*/*'], `${browser} manifest broadened its optional host permission`)
    assert.equal(manifest.web_accessible_resources, undefined, `${browser} manifest exposes web-accessible resources`)
    assert.equal(manifest.content_scripts, undefined, `${browser} manifest injects scripts on every page instead of on demand`)
  }
})

const BROWSER_OWNED_SHORTCUTS = [
  'Ctrl+Shift+I',
  'Ctrl+Shift+J',
  'Ctrl+Shift+C',
  'Ctrl+Shift+N',
  'Ctrl+Shift+T',
  'Ctrl+Shift+B',
  'Ctrl+Shift+L',
  'Ctrl+Shift+O',
  'Ctrl+Shift+D',
  'Ctrl+Shift+G',
  'Ctrl+Shift+R',
  'Ctrl+Shift+W',
  'Ctrl+Shift+Delete',
  'Alt+Shift+I',
  'Alt+Shift+T',
  'Alt+Shift+A',
  'Alt+Shift+B',
  'Alt+Shift+N',
  'F12',
]

test('no suggested shortcut collides with a Chrome or Edge shortcut on Windows or Linux', () => {
  for (const browser of ['chrome', 'edge', 'firefox']) {
    const commands = JSON.parse(read('manifests', `${browser}.json`)).commands
    const suggested = Object.entries(commands).map(([name, command]) => [name, command.suggested_key.default])
    for (const [name, shortcut] of suggested) {
      assert.ok(!BROWSER_OWNED_SHORTCUTS.includes(shortcut), `${browser} command ${name} suggests ${shortcut}, which the browser already uses`)
    }
    assert.equal(new Set(suggested.map(([, shortcut]) => shortcut)).size, suggested.length, `${browser} suggests one shortcut twice`)
  }
})

test('every browser manifest suggests the same shortcuts', () => {
  const shortcuts = (browser) => JSON.stringify(JSON.parse(read('manifests', `${browser}.json`)).commands)
  assert.equal(shortcuts('edge'), shortcuts('chrome'))
  assert.equal(shortcuts('firefox'), shortcuts('chrome'))
})

test('the documentation names the suggested shortcut for every platform', () => {
  const commands = JSON.parse(read('manifests', 'chrome.json')).commands
  const shortcuts = (name) => {
    const { default: windowsAndLinux, mac } = commands[name].suggested_key
    assert.match(mac, /^Command\+/, `${name} suggests ${mac} on Mac, which is not a Command shortcut`)
    assert.notEqual(mac, windowsAndLinux, `${name} suggests the same shortcut on every platform`)
    return [windowsAndLinux, mac]
  }
  const published = (guide) => Array.from(
    read(guide).matchAll(/`((?:Alt|Command|Ctrl|Shift)\+[^\s`]+)`/g),
    (match) => match[1],
  )
  assert.deepEqual(published('README.md'), Object.keys(commands).flatMap(shortcuts), 'README.md shortcuts')
  assert.deepEqual(published('DESIGN.md'), shortcuts('fill-login'), 'DESIGN.md shortcuts')
})

test('the Mac suggestions are unique and avoid common Command shortcuts', () => {
  const MAC_BROWSER_OWNED_SHORTCUTS = ['Command+Shift+T', 'Command+Shift+N', 'Command+Shift+B', 'Command+Shift+D', 'Command+Shift+J', 'Command+Shift+O', 'Command+Shift+R', 'Command+Shift+Delete']
  for (const browser of ['chrome', 'edge', 'firefox']) {
    const commands = JSON.parse(read('manifests', `${browser}.json`)).commands
    const suggested = Object.entries(commands).map(([name, command]) => [name, command.suggested_key.mac])
    for (const [name, shortcut] of suggested) {
      assert.ok(shortcut, `${browser} command ${name} has no Mac suggestion`)
      assert.ok(!MAC_BROWSER_OWNED_SHORTCUTS.includes(shortcut), `${browser} command ${name} suggests ${shortcut}, which the browser already uses on Mac`)
    }
    assert.equal(new Set(suggested.map(([, shortcut]) => shortcut)).size, suggested.length, `${browser} suggests one Mac shortcut twice`)
  }
})

test('a Chromium store upload carries no packing key and a keyed manifest is refused', async () => {
  const { verifyUploadManifest } = await import('./store-manifest.mjs')
  assert.doesNotThrow(() => verifyUploadManifest('chrome', { manifest_version: 3 }))
  assert.throws(() => verifyUploadManifest('chrome', { manifest_version: 3, key: 'fictional' }), /store refuses a packing key/)
  assert.throws(() => verifyUploadManifest('edge', { key: 'fictional' }), /store refuses a packing key/)
})

test('a Chromium package is refused when the native host contract does not allow the store id', async () => {
  const { verifyStoreManifest } = await import('./store-manifest.mjs')
  const identity = JSON.parse(read('contracts', 'native-host.json'))
  const manifest = JSON.parse(read('manifests', 'chrome.json'))
  const version = JSON.parse(read('package.json')).version
  manifest.version = version
  assert.equal(verifyStoreManifest('chrome', manifest, version, identity), identity.official_extension_id)
  const withoutStore = { ...identity, allowed_origins: identity.allowed_origins.filter((origin) => !origin.includes(identity.store_extension_id)) }
  assert.throws(() => verifyStoreManifest('chrome', manifest, version, withoutStore), /does not allow the store id/)
})

test('the lockfile and every shipping manifest match the package version', () => {
  const { version } = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.version, version, 'lockfile version')
  assert.equal(lock.packages[''].version, version, 'root package version')
  for (const browser of ['chrome', 'edge', 'firefox']) {
    assert.equal(JSON.parse(read('manifests', `${browser}.json`)).version, version, browser)
  }
})

test('sync updates all package versions without changing permissions or dependencies', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sesame-version-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'manifests'))
  const script = join(dir, 'scripts', 'version-contract.mjs')
  mkdirSync(dirname(script))
  copyFileSync(join(root, 'scripts', 'version-contract.mjs'), script)
  const run = (mode) => execFileSync(process.execPath, [script, mode], { stdio: 'pipe' })
  const version = '9.8.7'
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version }))
  const files = ['package-lock.json', 'manifests/chrome.json', 'manifests/edge.json', 'manifests/firefox.json']
  for (const file of files) copyFileSync(join(root, file), join(dir, file))
  assert.throws(() => run('check'), /package-lock.json.*chrome.json.*edge.json.*firefox.json/)
  run('sync')
  run('check')
  for (const file of files) {
    const expected = JSON.parse(read(file))
    expected.version = version
    if (file === 'package-lock.json') expected.packages[''].version = version
    assert.deepEqual(JSON.parse(readFileSync(join(dir, file), 'utf8')), expected)
  }
  const lock = join(dir, 'package-lock.json')
  const data = JSON.parse(readFileSync(lock, 'utf8'))
  delete data.packages[''].version
  writeFileSync(lock, JSON.stringify(data))
  assert.throws(() => run('check'), /package-lock.json/)
})

test('the Chromium download gives each release its own worker without changing the store files', async () => {
  const { chromiumDownloadEntries } = await import('./store-manifest.mjs')
  const manifest = JSON.parse(read('manifests', 'chrome.json'))
  const entries = [
    { path: 'background.js', data: Buffer.from('worker') },
    { path: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) },
  ]
  for (const version of ['1.2.3', '1.2.4']) {
    const files = chromiumDownloadEntries(entries, { ...manifest, version })
    const background = { ...manifest.background, service_worker: `background-${version}.js` }
    assert.deepEqual(files[0], { path: background.service_worker, data: Buffer.from('worker') })
    assert.deepEqual(JSON.parse(files[1].data), { ...manifest, version, background })
    assert.equal(entries[0].path, 'background.js')
    assert.deepEqual(JSON.parse(entries[1].data), manifest)
  }
})

test('the Chromium download rejects a missing, redirected or conflicting worker', async () => {
  const { chromiumDownloadEntries } = await import('./store-manifest.mjs')
  const manifest = JSON.parse(read('manifests', 'chrome.json'))
  const worker = { path: 'background.js', data: Buffer.from('worker') }
  assert.throws(() => chromiumDownloadEntries([], manifest), /missing/)
  assert.throws(() => chromiumDownloadEntries([worker], { ...manifest, background: { service_worker: 'popup.js' } }), /background.js/)
  assert.throws(() => chromiumDownloadEntries([worker], { ...manifest, version: '../bad' }), /version/)
  const conflict = { ...worker, path: `background-${manifest.version}.js` }
  assert.throws(() => chromiumDownloadEntries([worker, conflict], manifest), /already exists/)
})
