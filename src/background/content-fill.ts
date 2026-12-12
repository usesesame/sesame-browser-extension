import { contentSenderPage, type ContentSender, type ExpectedPage } from './tab-context'
import type { Coordinator } from './coordinator'
import type { FillContext } from './fill-state'

export type ContentFillType =
  | 'sesame:autofill'
  | 'sesame:autofill-identity'
  | 'sesame:autofill-card'
  | 'sesame:autofill-one-time-code'

export interface ContentFillHandlers {
  login(page: ExpectedPage): Promise<unknown>
  identity(page: ExpectedPage): Promise<unknown>
  card(page: ExpectedPage): Promise<unknown>
  oneTimeCode(page: ExpectedPage): Promise<unknown>
}

const handlerFor: Record<ContentFillType, keyof ContentFillHandlers> = {
  'sesame:autofill': 'login',
  'sesame:autofill-identity': 'identity',
  'sesame:autofill-card': 'card',
  'sesame:autofill-one-time-code': 'oneTimeCode',
}

export function isContentFillType(type: unknown): type is ContentFillType {
  return typeof type === 'string' && Object.hasOwn(handlerFor, type)
}

export function contentFillFailure(type: ContentFillType, code: string): unknown {
  return type === 'sesame:autofill'
    ? { state: 'unavailable', code }
    : { ok: false, code }
}

export function routeContentFill(
  type: ContentFillType,
  sender: ContentSender,
  fromExtensionPage: boolean,
  handlers: ContentFillHandlers,
): Promise<unknown> {
  const page = fromExtensionPage ? null : contentSenderPage(sender)
  if (!page) return Promise.resolve(contentFillFailure(type, 'page-changed'))
  return handlers[handlerFor[type]](page)
}

export interface ContentFillDeps {
  coordinator: Pick<Coordinator, 'fillActivePage' | 'fillIdentityActivePage' | 'fillCardActivePage' | 'fillOneTimeCodeActivePage'>
  cardSuggestionsEnabled(): Promise<boolean>
  loginFinished(result: FillContext): unknown
}

export function contentFillHandlers(deps: ContentFillDeps): ContentFillHandlers {
  return {
    login: async (page) => deps.loginFinished(await deps.coordinator.fillActivePage(undefined, page)),
    identity: (page) => deps.coordinator.fillIdentityActivePage(undefined, page),
    card: async (page) => (await deps.cardSuggestionsEnabled())
      ? deps.coordinator.fillCardActivePage(undefined, page)
      : { ok: false, code: 'card-suggestions-disabled' },
    oneTimeCode: (page) => deps.coordinator.fillOneTimeCodeActivePage(undefined, page),
  }
}
