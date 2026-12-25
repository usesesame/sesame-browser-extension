import { describe, expect, it } from 'vitest'
import { OVERLAY_CSS } from '../../src/content/overlay'

const CONFIRMATION_ONLY = ['confirmation', 'checkmark']
const HIDING = /\b(opacity|visibility|filter|backdrop-filter|clip-path|clip|mask[a-z-]*|content-visibility)\s*:/

function ruleBodies(css: string): { selector: string; body: string }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }))
}

function keyframes(css: string): { name: string; body: string }[] {
  return [...css.matchAll(/@keyframes\s+([a-z-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].map(([, name, body]) => ({ name, body }))
}

describe('the style sheet of the prompt inside pages', () => {
  it('the reset stays the first rule of the prompt', () => {
    expect(ruleBodies(OVERLAY_CSS)[0]).toEqual({ selector: ':host', body: 'all:initial;opacity:1 !important' })
  })

  it('the prompt never fades, clips or hides while it can be clicked', () => {
    const motions = keyframes(OVERLAY_CSS)
    expect(motions.map((motion) => motion.name)).toEqual(['arrive', 'confirmation', 'checkmark'])
    for (const motion of motions.filter(({ name }) => !CONFIRMATION_ONLY.includes(name))) {
      expect(motion.body, motion.name).not.toMatch(HIDING)
      expect(motion.body, motion.name).not.toMatch(/scale|rotate|skew|perspective/)
    }
    let rules = OVERLAY_CSS
    for (const motion of motions) rules = rules.replace(motion.body, '')
    for (const { selector, body } of ruleBodies(rules).slice(1)) expect(body, selector).not.toMatch(HIDING)
    const played = ruleBodies(rules).flatMap(({ selector, body }) => {
      const value = /\banimation:([^;]*)/.exec(body)?.[1] ?? ''
      return motions.filter(({ name }) => value.includes(name)).map(({ name }) => ({ selector, name }))
    })
    expect(new Set(played.map(({ name }) => name))).toEqual(new Set(['arrive', ...CONFIRMATION_ONLY]))
    for (const { selector, name } of played.filter(({ name }) => CONFIRMATION_ONLY.includes(name))) {
      expect(selector, name).toContain('.complete')
    }
  })

  it('the prompt loads nothing from its style sheet', () => {
    expect(OVERLAY_CSS).not.toMatch(/url\(|image-set\(|src\(|@import|@font-face/i)
  })

  it('every button in the prompt looks different until it can be used', () => {
    const waiting = ruleBodies(OVERLAY_CSS).find(({ selector }) => selector === ':is(.fill,.identity,.choice,.code):disabled')
    expect(waiting?.body).toContain('background-color:var(--off)')
    expect(waiting?.body).toContain('color:var(--off-ink)')
  })
})
