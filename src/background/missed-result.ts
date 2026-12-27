import { failureForTitle, failureMessage } from '../shared/fill-messages'
import type { PublicFillResult } from './fill-result'

export const MISSED_RESULT_BADGE = '!'
export const MISSED_RESULT_TITLE = 'Sesame did not fill this page. Open Sesame to see why.'

export interface ToolbarAction {
  getBadgeText?(details: { tabId: number }): Promise<string>
  getTitle?(details: { tabId: number }): Promise<string>
  setBadgeText(details: { tabId: number; text: string }): Promise<void>
  setTitle(details: { tabId: number; title: string }): Promise<void>
}

export type MissedFillResult = Extract<PublicFillResult, { state: 'unavailable' }>

export interface MissedResultNotice {
  hold(tabId: number, result: PublicFillResult): Promise<boolean>
  take(tabId: number): Promise<MissedFillResult | undefined>
  forget(tabId: number): void
}

export function createMissedResultNotice(action: ToolbarAction, defaultTitle: string): MissedResultNotice {
  const results = new Map<number, MissedFillResult>()
  const recovering = new Map<number, symbol>()

  async function setNotice(tabId: number, text: string, title: string): Promise<boolean> {
    try {
      await Promise.all([action.setBadgeText({ tabId, text }), action.setTitle({ tabId, title })])
      return true
    } catch {
      return false
    }
  }

  return {
    async hold(tabId, result) {
      if (!Number.isInteger(tabId) || result.state !== 'unavailable') return false
      const stored: MissedFillResult = { state: 'unavailable', code: result.code }
      if (result.lookalike !== undefined) stored.lookalike = result.lookalike
      if (result.surface !== undefined) stored.surface = result.surface
      recovering.delete(tabId)
      results.set(tabId, stored)
      const title = result.code === 'lookalike-domain' ? MISSED_RESULT_TITLE : failureMessage(stored)
      return setNotice(tabId, MISSED_RESULT_BADGE, title)
    },
    async take(tabId) {
      if (!Number.isInteger(tabId) || recovering.has(tabId)) return undefined
      let result = results.get(tabId)
      if (!result && action.getBadgeText && action.getTitle) {
        const read = Symbol()
        recovering.set(tabId, read)
        const [badge, title] = await Promise.all([action.getBadgeText({ tabId }), action.getTitle({ tabId })]).catch(() => [])
        if (recovering.get(tabId) !== read) return undefined
        recovering.delete(tabId)
        if (badge === MISSED_RESULT_BADGE) {
          const reason = failureForTitle(title) ?? { code: 'notice-lost' }
          result = { state: 'unavailable', ...reason }
        }
      }
      results.delete(tabId)
      await setNotice(tabId, '', defaultTitle)
      return result
    },
    forget(tabId) {
      recovering.delete(tabId)
      results.delete(tabId)
      void setNotice(tabId, '', defaultTitle)
    },
  }
}
