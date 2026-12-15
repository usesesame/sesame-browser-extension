import { describe, expect, it } from 'vitest'
import { SESAME_LINKS } from '../../src/shared/links'
import { HELP_LINKS } from '../../src/options/help-links'
import { DESKTOP_RELEASES_URL } from '../../src/protocol/connection-presentation'

describe('support links', () => {
  it('point only at the Sesame website and the Sesame repositories', () => {
    for (const value of Object.values(SESAME_LINKS)) {
      const url = new URL(value)
      expect(url.protocol).toBe('https:')
      const owned = url.hostname === 'usesesame.app' || (url.hostname === 'github.com' && url.pathname.startsWith('/usesesame/'))
      expect(owned).toBe(true)
    }
  })

  it('keep one desktop download address on the website download page', () => {
    expect(DESKTOP_RELEASES_URL).toBe(SESAME_LINKS.desktopReleases)
    expect(DESKTOP_RELEASES_URL).toBe('https://usesesame.app/releases')
  })

  it('label each link and warn before opening public bug reports', () => {
    for (const link of HELP_LINKS) {
      expect(link.label.length).toBeGreaterThan(0)
      if (link.href === SESAME_LINKS.issues) expect(link.hint).toContain('Never post passwords')
      else expect(link.hint).toBeUndefined()
    }
  })
})
