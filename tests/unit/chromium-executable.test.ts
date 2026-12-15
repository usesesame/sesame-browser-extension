import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { findChromiumExecutable } from '../support/chromium-executable'

vi.mock('node:fs', { spy: true })
vi.mock('playwright-core', () => ({ chromium: { executablePath: () => '/pinned/chromium' } }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('chooses Chromium when both system browsers are installed', () => {
  vi.stubEnv('SESAME_BROWSER_TEST_EXECUTABLE', undefined)
  vi.mocked(existsSync).mockImplementation((path) => String(path).startsWith('/usr/bin/'))
  expect(findChromiumExecutable()).toBe('/usr/bin/chromium')
})

it('skips branded Chrome on PATH and fails if no Chromium is installed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sesame-browser-path-'))
  try {
    vi.stubEnv('SESAME_BROWSER_TEST_EXECUTABLE', undefined)
    vi.stubEnv('PATH', dir)
    vi.mocked(existsSync).mockReturnValue(false)
    writeFileSync(join(dir, 'google-chrome'), '', { mode: 0o755 })
    expect(() => findChromiumExecutable()).toThrow(/No Chromium/)
    const chromium = join(dir, process.platform === 'win32' ? 'chromium.exe' : 'chromium')
    writeFileSync(chromium, '', { mode: 0o755 })
    expect(findChromiumExecutable()).toBe(chromium)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
