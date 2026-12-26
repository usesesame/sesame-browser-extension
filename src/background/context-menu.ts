import { tabFillContext, isSameActivePage, type ExpectedPage, type PageTab } from './tab-context'
import type { FillContext } from './fill-state'
import type { PublicFillResult } from './fill-result'

export const FILL_CONTEXT_MENU_ID = 'sesame-fill-login'
export const FILL_CONTEXT_MENU_TITLE = 'Fill with Sesame'

export type FillContextMenuContexts = ['page', 'editable']

export interface ContextMenuApi {
  removeAll(): Promise<void>
  create(
    properties: { id: string; title: string; contexts: FillContextMenuContexts },
    callback: () => void,
  ): unknown
}

export interface ContextMenuFillDeps {
  queryActiveTab(): Promise<PageTab | undefined>
  fillActivePage(page: ExpectedPage): Promise<FillContext>
  toPublicResult(context: FillContext): PublicFillResult
  showStatus(tabId: number, result: PublicFillResult, origin: string): Promise<unknown>
}

export type ContextMenuFillOutcome = 'ignored' | 'not-active' | 'filled' | 'unavailable'

export async function ensureFillContextMenu(menus: ContextMenuApi): Promise<void> {
  await menus.removeAll()
  menus.create({
    id: FILL_CONTEXT_MENU_ID,
    title: FILL_CONTEXT_MENU_TITLE,
    contexts: ['page', 'editable'],
  }, () => { /* noop */ })
}

export function createContextMenuFillHandler(deps: ContextMenuFillDeps) {
  return async function handleFillContextMenuClick(
    info: { menuItemId?: string | number },
    tab?: PageTab,
  ): Promise<ContextMenuFillOutcome> {
    if (info.menuItemId !== FILL_CONTEXT_MENU_ID) return 'ignored'
    const clickedTabId = tab?.id
    if (typeof clickedTabId !== 'number' || !Number.isInteger(clickedTabId)) return 'not-active'
    const active = await deps.queryActiveTab().catch(() => undefined)
    const page = tabFillContext(active)
    if (!page.ok || page.tabId !== clickedTabId || (tab?.url && active?.url !== tab.url)) return 'not-active'
    let result: PublicFillResult
    try {
      result = deps.toPublicResult(await deps.fillActivePage({ tabId: clickedTabId, origin: page.origin }))
    } catch {
      result = { state: 'unavailable', code: 'fill-failed' }
    }
    try {
      const current = await deps.queryActiveTab()
      if (isSameActivePage(page, current) && current?.url === active?.url) {
        await deps.showStatus(clickedTabId, result, page.origin)
      }
    } catch { /* noop */ }
    return result.state === 'filled' ? 'filled' : 'unavailable'
  }
}
