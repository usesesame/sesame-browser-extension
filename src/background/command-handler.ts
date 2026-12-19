import type { Coordinator } from './coordinator'
import type { MissedResultNotice } from './missed-result'
import { tabFillContext, type PageTab } from './tab-context'

export async function handleExtensionCommand(
  command: string,
  coordinator: Pick<Coordinator, 'fillActivePage' | 'fillIdentityActivePage'>,
  tab: PageTab | undefined,
  notice: Pick<MissedResultNotice, 'hold' | 'forget'>,
  readTab: (id: number) => Promise<(PageTab & { active: boolean }) | undefined>,
): Promise<boolean> {
  if (command === 'fill-login') {
    const page = tabFillContext(tab)
    const expected = page.ok ? { tabId: page.tabId, origin: page.origin } : undefined
    const { phase } = await coordinator.fillActivePage(undefined, expected)
    if (!expected) return true
    if (phase.name === 'complete') notice.forget(expected.tabId)
    if (phase.name === 'failed' && phase.code === 'page-restricted') {
      const current = await readTab(expected.tabId).catch(() => undefined)
      if (current?.active && current.id === expected.tabId && current.url === tab?.url) {
        await notice.hold(expected.tabId, { state: 'unavailable', code: 'shortcut-blocked' })
      }
    }
    return true
  }
  if (command === 'fill-identity') {
    await coordinator.fillIdentityActivePage()
    return true
  }
  return false
}
