import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..', '..')
const tokens = readFileSync(resolve(root, 'design/tokens.css'), 'utf8')
const systemDark = readFileSync(resolve(root, 'src/shared/dark-tokens.css'), 'utf8')
const themes = [
  ['light', tokens, ':root'],
  ['system dark', systemDark, ':root:not([data-theme="light"])'],
  ['explicit dark', tokens, ':root[data-theme="dark"]'],
] as const

function declarations(source: string, selector: string): Map<string, string> {
  const start = source.indexOf(`${selector} {`)
  expect(start).toBeGreaterThanOrEqual(0)
  const block = source.slice(source.indexOf('{', start) + 1, source.indexOf('}', start))
  return new Map([...block.matchAll(/--([a-z\d-]+):\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]))
}

function theme(source: string, selector: string): Map<string, string> {
  return new Map([...declarations(tokens, ':root'), ...declarations(source, selector)])
}

function color(values: Map<string, string>, key: string): string {
  const value = (values.get(key) ?? '').replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3')
  expect(value, `Missing or unsupported color token ${key}`).toMatch(/^#[a-f\d]{6}$/i)
  return value
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

function contrast(values: Map<string, string>, first: string, second: string): number {
  const [light, dark] = [luminance(color(values, first)), luminance(color(values, second))].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

describe('keyboard focus contrast', () => {
  for (const [name, source, selector] of themes) {
    it(`has at least 3:1 contrast on extension backgrounds in ${name}`, () => {
      const values = theme(source, selector)
      for (const background of ['sheet', 'surface', 'warn-bg']) {
        expect(contrast(values, 'focus-ring', background), `${name} focus on ${background}`).toBeGreaterThanOrEqual(3)
      }
      for (const background of ['frame', 'hall', 'step-2', 'step-3']) {
        expect(contrast(values, 'gold', background), `${name} focus on ${background}`).toBeGreaterThanOrEqual(3)
      }
    })
  }
})

describe('text contrast', () => {
  const pairs = [
    ['warn-text', 'warn-bg'],
    ['ok-text', 'ok-bg'],
    ['text', 'surface'],
    ['text-2', 'surface'],
    ['text-muted', 'surface'],
    ['text-muted', 'sheet'],
    ['text', 'soft'],
    ['text-2', 'soft'],
    ['gold-ink', 'gold'],
    ['gold-ink', 'gold-hover'],
    ['on-accent', 'accent'],
    ['stage-ink', 'stage'],
    ['frame-ink-2', 'frame'],
    ['stage-ink', 'step-2'],
    ['toast-ink', 'toast'],
  ] as const
  for (const [name, source, selector] of themes) {
    it(`keeps the text of the prompt readable, and the pages around it, in ${name}`, () => {
      const values = theme(source, selector)
      for (const [text, background] of pairs) {
        expect(contrast(values, text, background), `${name} ${text} on ${background}`).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})
