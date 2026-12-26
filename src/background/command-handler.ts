import type { Coordinator } from './coordinator'
import { publicFillResult } from './fill-result'
import type { MissedFillResult, MissedResultNotice } from './missed-result'
import { isSameActivePage, tabFillContext, type PageTab } from './tab-context'

export async function handleExtensionCommand(
  command: string,
  coordinator: Pick<Coordinator, 'fillActivePage' | 'fillIdentityActivePage'>,
  tab: PageTab | undefined,
  notice: Pick<MissedResultNotice, 'hold' | 'forget'>,
  readTab: (id: number) => Promise<(PageTab & { active: boolean }) | undefined>,
): Promise<boolean> {
  if (command !== 'fill-login' && command !== 'fill-identity') return false
  const page = tabFillContext(tab)
  if (!page.ok) return true
  const expected = { tabId: page.tabId, origin: page.origin }
  let failure: MissedFillResult | undefined
  if (command === 'fill-login') {
    const result = publicFillResult(await coordinator.fillActivePage(undefined, expected))
    if (result.state === 'unavailable') {
      failure = result.code === 'page-restricted' ? { state: 'unavailable', code: 'shortcut-blocked' } : result
    }
  } else {
    const result = await coordinator.fillIdentityActivePage(undefined, expected)
    if (!result.ok) failure = { state: 'unavailable', code: result.code, surface: 'identity' }
  }
  const current = await readTab(page.tabId).catch(() => undefined)
  if (current?.active && current.url === tab?.url && isSameActivePage(page, current)) {
    if (failure) await notice.hold(page.tabId, failure)
    else notice.forget(page.tabId)
  }
  return true
}
