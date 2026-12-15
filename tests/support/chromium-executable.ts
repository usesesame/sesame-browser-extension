import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { chromium } from 'playwright-core'

export function findChromiumExecutable(): string {
  const configured = process.env.SESAME_BROWSER_TEST_EXECUTABLE
  if (configured) {
    if (existsSync(configured)) return configured
    throw new Error(`SESAME_BROWSER_TEST_EXECUTABLE points at a missing file: ${configured}`)
  }
  const pinned = chromium.executablePath()
  if (pinned && existsSync(pinned)) return pinned
  const candidates = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/opt/helium-browser-bin/chrome',
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  const names = process.platform === 'win32' ? ['chromium.exe'] : ['chromium', 'chromium-browser']
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
    for (const name of names) {
      const file = join(dir, name)
      try {
        accessSync(file, constants.X_OK)
        if (statSync(file).isFile()) return file
      } catch {
        continue
      }
    }
  }
  throw new Error(
    'No Chromium executable found. Install one or set SESAME_BROWSER_TEST_EXECUTABLE.',
  )
}
