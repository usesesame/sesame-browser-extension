import { SESAME_LINKS } from '../shared/links'

export interface HelpLink {
  label: string
  hint?: string
  href: string
}

export const HELP_LINKS: HelpLink[] = [
  { label: 'Get support', href: SESAME_LINKS.support },
  { label: 'Privacy policy', href: SESAME_LINKS.privacy },
  { label: 'Security model', href: SESAME_LINKS.security },
  { label: 'Source code', href: SESAME_LINKS.source },
  { label: 'Sesame website', href: SESAME_LINKS.website },
  { label: 'Report a bug', hint: 'Reports are public. Never post passwords.', href: SESAME_LINKS.issues },
]
