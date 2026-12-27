import type { OverlayKind } from '../../src/content/overlay'
import type { PageKind } from '../../src/popup/page-surfaces'

export type Prompt = OverlayKind | null
export type Refusal = 'no-fields' | 'multiple-matches' | 'signup-or-password-change'
export interface FormCase {
  name: string
  lang: string
  html: string
  path?: string
  focus?: number
  offers: Exclude<PageKind, 'checking' | 'unchecked' | 'restricted'>
  prompt: Prompt[]
  writes: {
    login: Refusal | 'fill'
    username?: number
    repeatEmail?: number
    stored?: number
    generated?: number[]
  }
}

export function login(
  name: string, lang: string, html: string, prompt: Prompt[] = ['login', 'login'], username = 0, stored = 1,
): FormCase {
  return { name, lang, html, offers: 'login', prompt, writes: { login: 'fill', username, stored } }
}

export function emailFirst(name: string, lang: string, html: string, prompt: Prompt[] = ['username'], username = 0): FormCase {
  return { name, lang, html, offers: 'username', prompt, writes: { login: 'fill', username } }
}

export function passwordStep(name: string, lang: string, html: string, prompt: Prompt[] = ['login'], stored = 0): FormCase {
  return { name, lang, html, offers: 'login', prompt, writes: { login: 'fill', stored } }
}

export function unrelated(name: string, lang: string, html: string, prompt: Prompt[] = [null]): FormCase {
  return { name, lang, html, offers: 'none', prompt, writes: { login: 'no-fields' } }
}

export function signup(
  name: string, lang: string, html: string, prompt: Prompt[],
  username: number | undefined, generated: number[], repeatEmail?: number,
): FormCase {
  return {
    name, lang, html, offers: 'registration', prompt,
    writes: { login: 'signup-or-password-change', username, generated, repeatEmail },
  }
}
