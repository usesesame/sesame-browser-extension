// Reports only origin and bounded booleans; never reads input values.
import { selectedForm } from './page-forms'
export { isUsernameField } from './page-forms'

export interface LoginSurface {
  ok: true
  origin: string
}

export type LoginInspection =
  | { ok: true; surface: LoginSurface; hasUsernameField: boolean; hasPasswordField: boolean }
  | { ok: false; code: 'no-fields' | 'multiple-matches' }

export function inspectLoginSurface(): LoginInspection {
  const form = selectedForm()
  if (form === 'multiple-matches' || form?.kind === 'ambiguous') return { ok: false, code: 'multiple-matches' }
  if (!form || form.kind === 'none') return { ok: false, code: 'no-fields' }
  return {
    ok: true,
    surface: { ok: true, origin: window.location.origin },
    hasUsernameField: Boolean(form.username || form.email),
    hasPasswordField: Boolean(form.current || form.newPasswords.length),
  }
}
