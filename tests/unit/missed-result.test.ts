import { describe, expect, it, vi } from 'vitest'
import { MISSED_RESULT_BADGE, MISSED_RESULT_TITLE, createMissedResultNotice, type ToolbarAction } from '../../src/background/missed-result'
import { createLastFillTracker } from '../../src/background/last-fill'
import type { PublicFillResult } from '../../src/background/fill-result'

const lookalike: PublicFillResult = { state: 'unavailable', code: 'lookalike-domain', lookalike: 'examp1e.test' }

function fakeAction(): ToolbarAction & { setBadgeText: ReturnType<typeof vi.fn>; setTitle: ReturnType<typeof vi.fn> } {
  return {
    setBadgeText: vi.fn().mockResolvedValue(undefined),
    setTitle: vi.fn().mockResolvedValue(undefined),
  }
}

describe('a fill result the page could not show', () => {
  it('marks the toolbar button of that tab and hands the result to the next popup once', async () => {
    const action = fakeAction()
    const notice = createMissedResultNotice(action, 'Sesame')

    await expect(notice.hold(7, lookalike)).resolves.toBe(true)
    expect(action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: MISSED_RESULT_BADGE })
    expect(action.setTitle).toHaveBeenCalledWith({ tabId: 7, title: MISSED_RESULT_TITLE })

    await expect(notice.take(7)).resolves.toEqual(lookalike)
    expect(action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 7, text: '' })
    expect(action.setTitle).toHaveBeenLastCalledWith({ tabId: 7, title: 'Sesame' })
    await expect(notice.take(7)).resolves.toBeUndefined()
  })

  it('keeps only the public result fields', async () => {
    const notice = createMissedResultNotice(fakeAction(), 'Sesame')
    const extra = { ...lookalike, password: 'fictional-value', username: 'person@example.test' } as PublicFillResult

    await notice.hold(7, extra)

    expect(await notice.take(7)).toEqual({ state: 'unavailable', code: 'lookalike-domain', lookalike: 'examp1e.test' })
  })

  it('does not mark the toolbar for a successful fill', async () => {
    const action = fakeAction()
    const notice = createMissedResultNotice(action, 'Sesame')

    await expect(notice.hold(7, { state: 'filled', usernameFilled: true, passwordFilled: true, matchKind: 'exact' })).resolves.toBe(false)
    expect(action.setBadgeText).not.toHaveBeenCalled()
    await expect(notice.take(7)).resolves.toBeUndefined()
  })

  it('keeps results apart per tab and drops a result when its tab navigates or closes', async () => {
    const notice = createMissedResultNotice(fakeAction(), 'Sesame')
    await notice.hold(7, lookalike)
    await notice.hold(9, { state: 'unavailable', code: 'approval-declined' })

    notice.forget(7)

    await expect(notice.take(7)).resolves.toBeUndefined()
    await expect(notice.take(9)).resolves.toEqual({ state: 'unavailable', code: 'approval-declined' })
  })

  it('removes the visible warning when a retry succeeds or the page changes', async () => {
    const action = fakeAction()
    const notice = createMissedResultNotice(action, 'Sesame')
    await notice.hold(7, { state: 'unavailable', code: 'shortcut-blocked' })
    notice.forget(7)
    await Promise.resolve()
    expect(action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 7, text: '' })
    expect(action.setTitle).toHaveBeenLastCalledWith({ tabId: 7, title: 'Sesame' })
  })

  it('clears a badge left from before a worker restart when the popup opens', async () => {
    const action = fakeAction()
    const notice = createMissedResultNotice(action, 'Sesame')

    await expect(notice.take(7)).resolves.toBeUndefined()
    expect(action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '' })
  })

  it('reports that nothing was shown when the toolbar cannot be marked', async () => {
    const action = fakeAction()
    action.setBadgeText.mockRejectedValue(new Error('No tab with id: 7'))
    const notice = createMissedResultNotice(action, 'Sesame')

    await expect(notice.hold(7, lookalike)).resolves.toBe(false)
    await expect(notice.take(7)).resolves.toEqual(lookalike)
  })
})

it('shows only shared instructions on the toolbar and recovers them once after a restart', async () => {
  let text = ''
  let title = ''
  const action = {
    ...fakeAction(),
    setBadgeText: async (details: { text: string }) => { text = details.text },
    setTitle: async (details: { title: string }) => { title = details.title },
    getBadgeText: async () => text,
    getTitle: async () => title,
  }
  await createMissedResultNotice(action, 'Sesame').hold(7, { state: 'unavailable', code: 'multiple-matches' })
  expect(title).toBe('Click the login field, then try again.')
  const replacement = createMissedResultNotice(action, 'Sesame')
  expect(await replacement.take(7)).toEqual({ state: 'unavailable', code: 'multiple-matches' })
  expect(await replacement.take(7)).toBeUndefined()
})

it('does not repeat arbitrary toolbar text or keep a stale badge after navigation', async () => {
  const action = { ...fakeAction(), getBadgeText: async () => '!', getTitle: async () => 'mira@harbour.example' }
  const notice = createMissedResultNotice(action, 'Sesame')
  expect(await notice.take(7)).toEqual({ state: 'unavailable', code: 'notice-lost' })
  notice.forget(8)
  expect(action.setBadgeText).toHaveBeenCalledWith({ tabId: 8, text: '' })
})

it('discards a toolbar read that navigation or another click overtakes', async () => {
  const action = {
    ...fakeAction(),
    getBadgeText: async () => '!',
    getTitle: async () => 'Click the login field, then try again.',
  }
  const notice = createMissedResultNotice(action, 'Sesame')
  const stale = notice.take(7)
  notice.forget(7)
  const newer = notice.take(7)
  await expect(stale).resolves.toBeUndefined()
  await expect(newer).resolves.toMatchObject({ code: 'multiple-matches' })
  const interrupted = notice.take(7)
  await notice.hold(7, { state: 'unavailable', code: 'approval-declined' })
  await expect(interrupted).resolves.toBeUndefined()
  await expect(notice.take(7)).resolves.toMatchObject({ code: 'approval-declined' })
})

it('removes the busy notice when the first login succeeds, even from the prompt', async () => {
  const notice = createMissedResultNotice(fakeAction(), 'Sesame')
  const last = createLastFillTracker(Date.now, notice.forget)
  await notice.hold(7, { state: 'unavailable', code: 'fill-in-progress' })
  last.record(7, { usernameFilled: false, passwordFilled: true, matchKind: 'exact' })
  expect(await notice.take(7)).toBeUndefined()
  expect(last.lookup(7)?.passwordFilled).toBe(true)
})
