import { describe, expect, it, vi } from 'vitest'
import {
  createContextMenuFillHandler,
  ensureFillContextMenu,
  FILL_CONTEXT_MENU_ID,
  FILL_CONTEXT_MENU_TITLE,
  type ContextMenuFillDeps,
} from '../../src/background/context-menu'
import { publicFillResult } from '../../src/background/fill-result'
import type { FillContext } from '../../src/background/fill-state'

const page = { id: 7, url: 'https://harbour.example/login' }

function completedFill(): FillContext {
  return { phase: { name: 'complete', usernameFilled: true, passwordFilled: true, matchKind: 'exact' } }
}

function deps(overrides: Partial<ContextMenuFillDeps> = {}): ContextMenuFillDeps {
  return {
    queryActiveTab: vi.fn().mockResolvedValue(page),
    fillActivePage: vi.fn().mockResolvedValue(completedFill()),
    toPublicResult: publicFillResult,
    showStatus: vi.fn().mockResolvedValue(true),
    ...overrides,
  }
}

describe('the fill context menu click', () => {
  it('ignores a click that belongs to a different menu item', async () => {
    const handlerDeps = deps()
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: 'other-item' }, page)).resolves.toBe('ignored')
    expect(handlerDeps.fillActivePage).not.toHaveBeenCalled()
    expect(handlerDeps.showStatus).not.toHaveBeenCalled()
  })

  it('refuses a click when the menu tab is no longer the active tab', async () => {
    const handlerDeps = deps({ queryActiveTab: vi.fn().mockResolvedValue({ id: 9 }) })
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: FILL_CONTEXT_MENU_ID }, page)).resolves.toBe('not-active')
    expect(handlerDeps.fillActivePage).not.toHaveBeenCalled()
    expect(handlerDeps.showStatus).not.toHaveBeenCalled()
  })

  it('refuses a click without a tab', async () => {
    const handlerDeps = deps()
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: FILL_CONTEXT_MENU_ID }, undefined)).resolves.toBe('not-active')
    expect(handlerDeps.fillActivePage).not.toHaveBeenCalled()
  })

  it('refuses when the active tab cannot be resolved', async () => {
    const handlerDeps = deps({ queryActiveTab: vi.fn().mockRejectedValue(new Error('tabs unavailable')) })
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: FILL_CONTEXT_MENU_ID }, page)).resolves.toBe('not-active')
    expect(handlerDeps.fillActivePage).not.toHaveBeenCalled()
  })

  it('runs the existing fill pipeline for the active tab and shows the public result', async () => {
    const handlerDeps = deps()
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: FILL_CONTEXT_MENU_ID }, page)).resolves.toBe('filled')
    expect(handlerDeps.fillActivePage).toHaveBeenCalledExactlyOnceWith({ tabId: 7, origin: 'https://harbour.example' })
    expect(handlerDeps.showStatus).toHaveBeenCalledWith(7, {
      state: 'filled',
      usernameFilled: true,
      passwordFilled: true,
      matchKind: 'exact',
    }, 'https://harbour.example')
  })

  it('reports an unavailable fill without throwing', async () => {
    const handlerDeps = deps({ fillActivePage: vi.fn().mockRejectedValue(new Error('worker stopped')) })
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: FILL_CONTEXT_MENU_ID }, page)).resolves.toBe('unavailable')
    expect(handlerDeps.showStatus).toHaveBeenCalledWith(7, { state: 'unavailable', code: 'fill-failed' }, 'https://harbour.example')
  })

  it('stays quiet when the tab has no overlay to show the status', async () => {
    const handlerDeps = deps({ showStatus: vi.fn().mockResolvedValue(false) })
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: FILL_CONTEXT_MENU_ID }, page)).resolves.toBe('filled')
  })

  it('does not fail when showing the status is blocked', async () => {
    const handlerDeps = deps({ showStatus: vi.fn().mockRejectedValue(new Error('frame gone')) })
    const handleClick = createContextMenuFillHandler(handlerDeps)

    await expect(handleClick({ menuItemId: FILL_CONTEXT_MENU_ID }, page)).resolves.toBe('filled')
  })
})

describe('the fill context menu entry', () => {
  it('replaces its own menu item so install and startup do not duplicate it', async () => {
    const menus = {
      removeAll: vi.fn().mockResolvedValue(undefined),
      create: vi.fn().mockReturnValue('1'),
    }

    await ensureFillContextMenu(menus)

    expect(menus.removeAll).toHaveBeenCalledTimes(1)
    expect(menus.create).toHaveBeenCalledTimes(1)
    expect(menus.create).toHaveBeenCalledWith({
      id: FILL_CONTEXT_MENU_ID,
      title: FILL_CONTEXT_MENU_TITLE,
      contexts: ['page', 'editable'],
    }, expect.any(Function))
    expect(menus.removeAll.mock.invocationCallOrder[0])
      .toBeLessThan(menus.create.mock.invocationCallOrder[0])
  })
})

it('never shows the context menu result on a replacement page', async () => {
  const handlerDeps = deps({
    queryActiveTab: vi.fn().mockResolvedValueOnce(page).mockResolvedValue({ ...page, url: 'https://other.example' }),
  })
  await createContextMenuFillHandler(handlerDeps)({ menuItemId: FILL_CONTEXT_MENU_ID }, page)
  expect(handlerDeps.showStatus).not.toHaveBeenCalled()
})

it('rejects a context menu click after the invoking site has changed', async () => {
  const handlerDeps = deps({ queryActiveTab: vi.fn().mockResolvedValue({ ...page, url: 'https://other.example' }) })
  await createContextMenuFillHandler(handlerDeps)({ menuItemId: FILL_CONTEXT_MENU_ID }, page)
  expect(handlerDeps.fillActivePage).not.toHaveBeenCalled()
})

it('passes ambiguous forms through the context menu without changing the reason', async () => {
  const handlerDeps = deps({ fillActivePage: vi.fn().mockResolvedValue({ phase: { name: 'failed', code: 'multiple-matches' } }) })
  await createContextMenuFillHandler(handlerDeps)({ menuItemId: FILL_CONTEXT_MENU_ID }, page)
  expect(handlerDeps.showStatus).toHaveBeenCalledWith(7, { state: 'unavailable', code: 'multiple-matches' }, 'https://harbour.example')
})
