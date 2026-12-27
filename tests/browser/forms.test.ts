import { resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { build } from 'vite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { forms } from '../forms'
import type { FormCase } from '../forms/cases'
import type { probe } from '../forms/probe'
import { findChromiumExecutable } from '../support/chromium-executable'

declare global {
  interface Window { formChecks: { probe: typeof probe } }
}

let browser: Browser
let page: Page
let body: string

beforeAll(async () => {
  const output = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: { entry: resolve('tests/forms/probe.ts'), formats: ['iife'], name: 'formChecks' },
    },
  })
  const result = Array.isArray(output) ? output[0] : output
  if (!('output' in result)) throw new Error('Expected a single build')
  const bundle = result.output.find(item => item.type === 'chunk')
  if (!bundle) throw new Error('Missing content bundle')
  browser = await chromium.launch({ executablePath: findChromiumExecutable(), headless: true })
  page = await browser.newPage()
  await page.addInitScript({ content: `${bundle.code}\nwindow.formChecks = formChecks` })
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body })
    : route.abort())
})

afterAll(async () => { await browser?.close() })

const results = new Map<FormCase, ReturnType<typeof probe>>()

async function read(form: FormCase) {
  const existing = results.get(form)
  if (existing) return existing
  body = `<!doctype html><html lang="${form.lang}"><meta charset="utf-8"><body>${form.html}</body></html>`
  await page.goto('https://harbour.example' + (form.path ?? '/'))
  const result = await page.evaluate(focus => window.formChecks.probe(focus), form.focus)
  results.set(form, result)
  return result
}

function differences(form: FormCase, actual: ReturnType<typeof probe>) {
  const { writes } = form
  const final = form.prompt.flatMap((_, index) => {
    if (index === writes.username || index === writes.repeatEmail) return [`${index}=username`]
    if (index === writes.stored) return [`${index}=stored`]
    if (writes.generated?.includes(index)) return [`${index}=generated`]
    return []
  })
  const expected = {
    offers: form.offers, prompt: form.prompt, login: writes.login,
    written: writes.login === 'fill' ? final : [], final,
  }
  const diff = (Object.keys(expected) as (keyof typeof expected)[]).flatMap(key => {
    if (key === 'final' && writes.login === 'fill' && actual.final.join() === actual.written.join()) return []
    const want = JSON.stringify(expected[key])
    const got = JSON.stringify(actual[key])
    return want === got ? [] : [`${key} expected ${want}, got ${got}`]
  })
  return diff.length ? diff : actual.issues
}

for (const form of forms) {
  it(form.name, async () => {
    const diff = differences(form, await read(form))
    expect(diff.length, diff.join(' | ')).toBe(0)
  })
}

it('popup, prompt and fill agree on every form', async () => {
  const problems: string[] = []
  for (const form of forms) {
    const { issues } = await read(form)
    if (issues.length) problems.push(`${form.name}: ${issues.join(' | ')}`)
  }
  expect(problems).toEqual([])
})
