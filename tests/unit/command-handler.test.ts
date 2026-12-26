import { describe, expect, it, vi } from 'vitest'
import { handleExtensionCommand } from '../../src/background/command-handler'
import { FILL_MESSAGES } from '../../src/shared/fill-messages'

const tab = { id: 8, url: 'https://example.test/login', active: true }

function setup() {
  const coordinator = {
    fillActivePage: vi.fn().mockResolvedValue({ phase: { name: 'failed', code: 'page-restricted' } }),
    fillIdentityActivePage: vi.fn().mockResolvedValue({ ok: true, filledFields: ['email'] }),
  }
  const notice = { hold: vi.fn(), forget: vi.fn() }
  const readTab = vi.fn().mockResolvedValue(tab)
  const run = (command = 'fill-login') => handleExtensionCommand(command, coordinator, tab, notice, readTab)
  return { coordinator, notice, readTab, run }
}

describe('login shortcut recovery', () => {
  it.each([undefined, { id: 8 }, { ...tab, url: 'chrome://settings/' }])('ignores an unusable shortcut target %o', async target => {
    const { coordinator, notice, readTab } = setup()
    expect(await handleExtensionCommand('fill-login', coordinator, target, notice, readTab)).toBe(true)
    expect(coordinator.fillActivePage).not.toHaveBeenCalled()
    expect(readTab).not.toHaveBeenCalled()
    expect(notice.hold).not.toHaveBeenCalled()
  })

  it('marks only the invoking tab after a restriction and never repeats the fill', async () => {
    const { coordinator, notice, run } = setup()
    await run()
    expect(coordinator.fillActivePage).toHaveBeenCalledExactlyOnceWith(undefined, { tabId: 8, origin: 'https://example.test' })
    expect(notice.hold).toHaveBeenCalledExactlyOnceWith(8, { state: 'unavailable', code: 'shortcut-blocked' })
    expect(FILL_MESSAGES['shortcut-blocked']).toMatch(/new tab/i)
  })

  it.each([{ ...tab, active: false }, { ...tab, url: 'https://example.test/other' }, { ...tab, id: 9 }, undefined])('ignores a stale target %o', async current => {
    const { notice, readTab, run } = setup()
    readTab.mockResolvedValue(current)
    await run()
    expect(notice.hold).not.toHaveBeenCalled()
  })

  it('handles a tab closing during the result check', async () => {
    const { notice, readTab, run } = setup()
    readTab.mockRejectedValue(new Error('Tab closed'))
    await expect(run()).resolves.toBe(true)
    expect(notice.hold).not.toHaveBeenCalled()
  })

  it.each(['approval-declined', 'cancelled', 'page-changed', 'multiple-matches', 'fill-in-progress', 'page-check-failed'])('does not turn %s into a permission warning', async code => {
    const { coordinator, notice, run } = setup()
    coordinator.fillActivePage.mockResolvedValue({ phase: { name: 'failed', code } })
    await run()
    expect(notice.hold).toHaveBeenCalledExactlyOnceWith(8, { state: 'unavailable', code })
  })

  it('clears the warning after a successful retry', async () => {
    const { coordinator, notice, run } = setup()
    coordinator.fillActivePage.mockResolvedValue({ phase: { name: 'complete' } })
    await run()
    expect(notice.forget).toHaveBeenCalledWith(8)
    expect(notice.hold).not.toHaveBeenCalled()
  })

  it('leaves identity and unknown commands separate', async () => {
    const { coordinator, notice, run } = setup()
    expect(await run('other')).toBe(false)
    expect(await run('fill-identity')).toBe(true)
    expect(coordinator.fillIdentityActivePage).toHaveBeenCalledOnce()
    expect(coordinator.fillActivePage).not.toHaveBeenCalled()
    expect(notice.hold).not.toHaveBeenCalled()
  })
})

it('reports an identity shortcut failure for the invoking page', async () => {
  const { coordinator, notice, run } = setup()
  coordinator.fillIdentityActivePage.mockResolvedValue({ ok: false, code: 'no-match' })
  await run('fill-identity')
  expect(coordinator.fillIdentityActivePage).toHaveBeenCalledExactlyOnceWith(undefined, { tabId: 8, origin: 'https://example.test' })
  expect(notice.hold).toHaveBeenCalledExactlyOnceWith(8, { state: 'unavailable', code: 'no-match', surface: 'identity' })
})
