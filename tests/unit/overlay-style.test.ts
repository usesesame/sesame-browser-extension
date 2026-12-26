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
    expect(ruleBodies(OVERLAY_CSS)[0].selector).toBe(':host')
    expect(ruleBodies(OVERLAY_CSS)[0].body).toMatch(/^all:initial;display:none !important;pointer-events:none !important;opacity:1 !important;/)
  })

  it('a page cannot colour the words of the prompt by selecting or linking to them', () => {
    const rules = ruleBodies(OVERLAY_CSS)
    expect(rules.find(({ selector }) => selector === '.card')?.body).toContain('user-select:none;')
    for (const mark of ['*::target-text', '*::search-text']) {
      expect(rules.find(({ selector }) => selector === mark)?.body, mark)
        .toBe('all:initial;color:currentColor;-webkit-text-fill-color:currentColor')
    }
  })

  it('nothing a page defines reaches the prompt by name', () => {
    expect(OVERLAY_CSS).not.toContain('--')
    expect(OVERLAY_CSS).not.toMatch(/undefined|:;|:}/)
    const families = [...OVERLAY_CSS.matchAll(/font-family:([^;}]+)/g)].map(([, value]) => value)
    expect(new Set(families)).toEqual(new Set(['system-ui,sans-serif']))
    const cards = ruleBodies(OVERLAY_CSS).filter(({ selector }) => selector === '.card' )
    expect(cards.filter(({ body }) => body.startsWith('all:initial;'))).toHaveLength(2)
  })

  it('the prompt never fades, clips or hides while it can be clicked', () => {
    const motions = keyframes(OVERLAY_CSS)
    expect(motions.map((motion) => motion.name)).toEqual(['arrive', 'confirmation', 'checkmark'])
    for (const motion of motions.filter(({ name }) => !CONFIRMATION_ONLY.includes(name))) {
      expect(motion.body, motion.name).not.toMatch(HIDING)
      expect(motion.body, motion.name).not.toMatch(/scale|rotate|skew|perspective/)
      for (const [, distance] of motion.body.matchAll(/translate[XY]?\((-?[\d.]+)px/g)) {
        expect(Math.abs(Number(distance)), motion.name).toBeLessThanOrEqual(8)
      }
    }
    let rules = OVERLAY_CSS
    for (const motion of motions) rules = rules.replace(motion.body, '')
    for (const { selector, body } of ruleBodies(rules).slice(1)) expect(body.replace('visibility:inherit;', ''), selector).not.toMatch(HIDING)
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

  it('a waiting button is never painted like a ready one', () => {
    const waiting = ruleBodies(OVERLAY_CSS).filter(({ selector }) => selector === ':is(.fill,.identity,.choice,.code):disabled')
    expect(waiting).toHaveLength(2)
    const ready = ruleBodies(OVERLAY_CSS)
      .filter(({ selector }) => selector === '.fill' || selector === 'button,select')
      .map(({ body }) => /background-color:([^;]+)/.exec(body)?.[1])
    expect(ready).toHaveLength(4)
    for (const { body } of waiting) {
      const colour = /background-color:([^;]+)/.exec(body)?.[1]
      expect(colour).toMatch(/^#[0-9a-f]{6}$/)
      expect(ready).not.toContain(colour)
    }
  })
})
