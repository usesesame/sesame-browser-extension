import { isVisibleElement, isVisibleInput } from '../shared/dom'
import { looksLikeOneTimeCode } from './code-hints'
import { collectFormControls, controlText, focusedControl, labelText, shortText, tokens, type FormControl } from './input-scan'

type Owner = Element | Document | ShadowRoot
type FormKind = 'none' | 'username' | 'login' | 'registration' | 'password-change' | 'ambiguous'

export interface PageForm {
  kind: FormKind
  owner: Owner
  controls: FormControl[]
  knownInputs: WeakSet<HTMLInputElement>
  username?: HTMLInputElement
  email?: HTMLInputElement
  repeatEmail?: HTMLInputElement
  current?: HTMLInputElement
  newPasswords: HTMLInputElement[]
}

const words = {
  username: /user|login|sign ?in|e ?mail|account|identifier|handle|phone|mobile|usuario|correo|utilisateur|courriel|benutzer|nutzer|usuário|utente|gebruiker|naudotojo|vartotojo|użytkownik|kullanıcı|почт|логин|пользовател|用户名|邮箱|電郵|ユーザー|メール|아이디|이메일|البريد|المستخدم|ईमेल/,
  email: /e ?mail|correo|courriel|почт|邮箱|電郵|メール|이메일|البريد|ईमेल/,
  login: /\b(?:log ?in|sign ?in|log ?on|authenticate|authentication|session|welcome back|connexion|se connecter|iniciar sesi[oó]n|acceder|ingresar|entrar|iniciar sess[aã]o|accedi|anmelden|einloggen|inloggen|zaloguj|prisijungti|prisijungimas|giriş yap|masuk|đăng nhập)\b|войти|вход|увійти|登录|登入|ログイン|サインイン|로그인|تسجيل الدخول|लॉग इन|साइन इन/,
  next: /\b(?:next|continue|suivant|continuer|siguiente|continuar|avanti|continua|weiter|volgende|dalej|toliau|tęsti|devam|lanjut|tiếp tục)\b|далее|продолжить|下一步|继续|次へ|続行|다음|متابعة|التالي|आगे/,
  signup: /sign ?up|regist(?:er|ration|rier)|create (?:an? )?account|createaccount|join now|inscri|créer un compte|crear cuenta|crear una cuenta|crear contraseña|cadast|criar conta|crea account|konto erstellen|registru|załóż konto|kayıt ol|daftar|đăng ký|регистра|создать аккаунт|注册|註冊|新規登録|アカウント作成|회원가입|إنشاء حساب|साइन अप/,
  fresh: /(?:new|create|reset|set|choose|repeat|retype|change) ?(?:(?:your|a) ?)?(?:pass|pwd|pw)|(?:pass(?:word)?|pwd) ?(?:new|repeat|again)|nouveau mot de passe|nueva contraseña|nova senha|nuova password|neues passwort|nieuw wachtwoord|nowe hasło|naujas slaptažodis|yeni şifre|новый пароль|新密码|新密碼|新しいパスワード|새 비밀번호|كلمة مرور جديدة|नया पासवर्ड/,
  newField: /\bnew\b|\bnouveau\b|\bnueva\b|\bneues\b|\bneues? kennwort\b/,
  repeat: /confirm|repeat|retype|re ?enter|verify|again|wiederhol|bestätig|répét|repet|repite|pakarto|повтор|подтвер|确认|確認|再入力|확인|تأكيد/,
  current: /(?:current|old|existing) ?(?:pass|pwd|pw)|(?:pass(?:word)?|pwd) ?(?:current|old)|mot de passe actuel|contraseña actual|senha atual|aktuelles passwort|altes passwort|dabartinis slaptažodis|текущий пароль|старый пароль|当前密码|旧密码|現在のパスワード|현재 비밀번호|كلمة المرور الحالية/,
  unrelated: /newsletter|subscri|mailing list|search|query|filter|coupon|promo|voucher|contact|comment|checkout|check out|payment|invite|invitation|refer(?:ral)?|friend|recipient|gift|backup|recovery|emergency|secondary|parent|guardian|billing|shipping|forgot|reset|recherche|buscar|suche|abonn|подпис|поиск|搜索|検索|購読|بحث/,
  protectedField: /captcha|verification|security ?code|one ?time|\botp\b|\b(?:cvv|cvc|password|passcode|pwd|passwd)\b|card ?number/,
  cardCode: /\b(?:cvv|cvc|security code)\b/,
  otherField: /\b(?:q|code|pin|find|address|city|country|postcode|company|organization|name|display)\b|(?:full|first|last|given|family) ?name/,
}

function normalized(value: string) {
  return value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[\s_./-]+/g, ' ')
}

function attribute(element: Element, name: string) {
  return Element.prototype.getAttribute.call(element, name)?.slice(0, 512) ?? ''
}

function description(element: Element) {
  const details = ['name', 'id', 'aria-label', 'title', 'role'].map((key) => attribute(element, key))
  if (element instanceof HTMLFormElement) details.push(attribute(element, 'action').split(/[?#]/, 1)[0])
  return details.join(' ')
}

function fieldHint(field: HTMLInputElement, labels: string) {
  return normalized(controlText(field, labels))
}

function identifierScore(field: HTMLInputElement, hint: string, auto = tokens(attribute(field, 'autocomplete'))) {
  if (!['text', 'tel', 'email'].includes(field.type)) return -1
  if (auto.some((token) => !['off', 'on', 'username', 'email', 'tel', 'webauthn'].includes(token)
    && !token.startsWith('section-'))) return -1
  if (words.unrelated.test(hint) || words.protectedField.test(hint) || looksLikeOneTimeCode(hint)) return -1
  if (auto.includes('username')) return 4
  if (field.type === 'email' || auto.includes('email')) return 3
  if (words.username.test(hint) || field.type === 'tel') return 2
  return words.otherField.test(hint) ? -1 : 0
}

export function isUsernameField(input: HTMLInputElement): boolean {
  return identifierScore(input, fieldHint(input, labelText(input))) > 0
}

const containers = 'section,article,aside,dialog,main,header,footer,nav,[role="dialog"],[role="form"],[role="search"]'

function formlessContainers(controls: FormControl[]) {
  const passwords = new Set<Element>()
  const identifiers = new Set<Element>()
  for (const control of controls) {
    if (control.form || !(control instanceof HTMLInputElement)) continue
    const parents = control.type === 'password' ? passwords : identifiers
    for (let node = control.parentElement; node && !parents.has(node); node = node.parentElement) {
      parents.add(node)
      if (node instanceof HTMLFormElement || node.matches(containers)) break
    }
  }
  return (element: Element): Owner => {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (node instanceof HTMLFormElement) break
      if (node.matches(containers) || (passwords.has(node) && identifiers.has(node))) return node
      const id = normalized(attribute(node, 'id'))
      if (!passwords.has(node) && (words.login.test(id) || words.unrelated.test(id))) return node
    }
    return element.getRootNode() as Owner
  }
}

interface Group {
  owner: Owner
  controls: FormControl[]
  submit?: HTMLButtonElement | HTMLInputElement
  heading: string
}

function groupFor(groups: Map<Owner, Group>, owner: Owner) {
  let group = groups.get(owner)
  if (!group) {
    group = { owner, controls: [], heading: '' }
    groups.set(owner, group)
  }
  return group
}

function separateLoginFieldsets(form: PageForm, forms: PageForm[]) {
  if (form.kind !== 'login' || form.controls.length < 3 || !(form.owner instanceof HTMLFormElement)) return
  const section = form.current?.closest('fieldset')
  if (!section || !form.username || !section.contains(form.username)) return
  const others = new Map<HTMLFieldSetElement, FormControl[]>()
  form.controls = form.controls.filter((control) => {
    const other = control.closest('fieldset')
    if (!other || section.contains(other) || other.contains(section)) return true
    const controls = others.get(other) ?? []
    controls.push(control)
    others.set(other, controls)
    return false
  })
  for (const [owner, controls] of others) {
    forms.push({ owner, controls, kind: 'none', knownInputs: form.knownInputs, newPasswords: [] })
  }
}

function containsField(owner: Owner, field: FormControl) {
  let node: Element = field
  while (!Node.prototype.contains.call(owner, node)) {
    const root = Node.prototype.getRootNode.call(node)
    if (!(root instanceof ShadowRoot)) return false
    node = root.host
  }
  return true
}

function explicitSubmit(button: HTMLButtonElement | HTMLInputElement) {
  return attribute(button, 'type').toLowerCase() === 'submit'
}

function submitText(button: Group['submit']) {
  if (!button) return ''
  const text = button instanceof HTMLButtonElement ? shortText(button) : attribute(button, 'value')
  return normalized(text + ' ' + attribute(button, 'aria-label'))
}

export function readPageForms() {
  const labels = new Map<Node, Map<string, HTMLLabelElement[]>>()
  const headings: HTMLElement[] = []
  const buttons: (HTMLInputElement | HTMLButtonElement)[] = []
  const scan = collectFormControls(document, {
    visit(element) {
      const name = element.localName
      if (name === 'label' && element instanceof HTMLLabelElement && element.htmlFor && element.htmlFor.length <= 512) {
        const root = element.getRootNode()
        const entries = labels.get(root) ?? new Map<string, HTMLLabelElement[]>()
        labels.set(root, entries)
        const bound = entries.get(element.htmlFor) ?? []
        if (bound.length < 4) bound.push(element)
        entries.set(element.htmlFor, bound)
      } else if ((name === 'button' && element instanceof HTMLButtonElement) || (name === 'input' && element instanceof HTMLInputElement)) {
        if (element.type === 'submit') buttons.push(element)
      } else if ((name === 'legend' || name[0] === 'h') && (element instanceof HTMLHeadingElement || element instanceof HTMLLegendElement)) {
        headings.push(element)
      }
    },
  })
  const groups = new Map<Owner, Group>()
  const forms: PageForm[] = []
  const inputs: HTMLInputElement[] = []
  if (scan.truncated) return { forms, inputs, scan }
  const visible: FormControl[] = []
  for (const control of scan.controls) {
    if (control instanceof HTMLInputElement) {
      if (!isVisibleInput(control)) continue
      inputs.push(control)
      if (!['text', 'email', 'tel', 'number', 'search', 'password', 'url'].includes(control.type)) continue
    } else if (control.disabled || (control instanceof HTMLTextAreaElement && control.readOnly)
      || !isVisibleElement(control)) continue
    visible.push(control)
  }
  const containerOf = formlessContainers(visible)
  for (const control of visible) {
    groupFor(groups, control.form ?? containerOf(control)).controls.push(control)
  }
  for (const button of buttons) {
    const group = groups.get(button.form ?? containerOf(button))
    if (!group || (group.submit && (explicitSubmit(group.submit) || !explicitSubmit(button)))) continue
    if (button.getAttribute('role') === 'link' || !isVisibleElement(button)) continue
    if (button.hasAttribute('formaction') && button.form
      && attribute(button, 'formaction') !== attribute(button.form, 'action')) continue
    group.submit = button
  }
  for (const heading of headings) {
    const owner = heading.closest('form') ?? containerOf(heading)
    const only = groups.size === 1 ? groups.values().next().value : undefined
    const group = groups.get(owner) ?? (only && containsField(owner, only.controls[0]) ? only : undefined)
    if (group && group.heading.length < 512 && isVisibleElement(heading)) group.heading += ' ' + shortText(heading)
  }
  const knownInputs = new WeakSet(scan.inputs)
  for (const group of groups.values()) {
    const form = readGroup(group, knownInputs, (input) => {
      const bound = input.id.length <= 512 ? labels.get(input.getRootNode())?.get(input.id) : undefined
      const wrapping = input.closest('label')
      const texts = bound?.map(shortText) ?? []
      if (wrapping && !bound?.includes(wrapping)) texts.push(shortText(wrapping))
      return fieldHint(input, texts.join(' '))
    })
    forms.push(form)
    separateLoginFieldsets(form, forms)
  }
  return { forms, inputs, scan }
}

function passwordRole(input: HTMLInputElement, auto: string[], hint: string) {
  if (auto.some((token) => token.startsWith('cc-') || token === 'one-time-code')
    || looksLikeOneTimeCode(hint) || words.cardCode.test(hint)) return 'other'
  if ((input.getAttribute('autocomplete')?.length ?? 0) > 512) return 'ambiguous'
  const fresh = auto.includes('new-password') || words.fresh.test(hint) || words.newField.test(hint)
    || words.signup.test(hint) || words.repeat.test(hint)
  const current = auto.includes('current-password') || words.current.test(hint)
  if (fresh && current) return 'ambiguous'
  if (fresh) return 'new'
  return current ? 'current' : 'unspecified'
}

function readGroup(group: Group, knownInputs: WeakSet<HTMLInputElement>, hintFor: (input: HTMLInputElement) => string): PageForm {
  const { owner, controls } = group
  const form: PageForm = { owner, controls, knownInputs, kind: 'none', newPasswords: [] }
  const passwords: HTMLInputElement[] = []
  const identifiers: { input: HTMLInputElement; score: number; email: boolean; repeat: boolean }[] = []
  const details = owner instanceof Element ? normalized(description(owner)) : ''
  const submit = submitText(group.submit)
  const heading = normalized(group.heading)
  const context = details + ' ' + heading + ' ' + submit
  const signIn = words.login.test(context)
  let currentCount = 0
  let freshCount = 0
  for (const input of controls) {
    if (!(input instanceof HTMLInputElement)) continue
    const hint = hintFor(input)
    const auto = tokens(attribute(input, 'autocomplete'))
    if (input.type === 'password') {
      const role = passwordRole(input, auto, hint)
      if (role === 'other') continue
      if (role === 'ambiguous') {
        form.kind = 'ambiguous'
        return form
      }
      passwords.push(input)
      if (role === 'new') freshCount++
      else if (role === 'current') {
        currentCount++
        form.current = input
      }
    } else {
      const score = identifierScore(input, hint, auto)
      if (score < 0) continue
      const email = input.type === 'email' || auto.includes('email') || words.email.test(hint)
      identifiers.push({ input, score, email, repeat: email && words.repeat.test(hint) })
    }
  }
  const sharedEntry = !passwords.length && words.login.test(heading)
  const registration = words.signup.test(details) || words.signup.test(submit) || words.fresh.test(context)
    || (!sharedEntry && words.signup.test(heading))
  const login = passwords.length === 1 && !freshCount && !registration
  const section = login ? passwords[0].closest('fieldset') : null
  const local = section && identifiers.filter((item) => section.contains(item.input))
  const candidates = local?.length ? local : identifiers
  const primary = candidates.filter((item) => !item.repeat && (item.score || candidates.length === 1))
  const best = primary.reduce<typeof primary[number] | undefined>((top, item) =>
    !top || item.score > top.score ? item : top, undefined)
  if (!passwords.length) {
    const address = normalized(location.pathname?.slice(0, 512) ?? '')
    if (!best || (!best.score && !signIn) || registration || words.unrelated.test(context)
      || controls.some((control) => !(control instanceof HTMLInputElement)
        || tokens(control.autocomplete).includes('one-time-code'))) return form
    if (controls.length > 1 && (!signIn || owner instanceof HTMLFormElement)) return form
    if (!signIn && !words.next.test(submit) && !words.login.test(address)) return form
    form.kind = 'username'
    form.username = best.input
    return form
  }
  const incompleteChange = currentCount > 0 && currentCount + freshCount !== passwords.length
  if (passwords.length > 3 || currentCount > 1 || incompleteChange) {
    form.kind = 'ambiguous'
  } else if (login) {
    form.kind = 'login'
    form.current = passwords[0]
    if (!words.unrelated.test(context) || signIn) form.username = best?.input
  } else {
    form.newPasswords = passwords.filter((input) => input !== form.current)
    form.kind = !form.newPasswords.length ? 'ambiguous' : form.current ? 'password-change' : 'registration'
    form.username = primary.find((item) => !item.email && item.score > 0)?.input
    form.email = primary.find((item) => item.email)?.input
    form.repeatEmail = identifiers.find((item) => item.repeat)?.input
  }
  return form
}

export function formOfField(forms: PageForm[], field: FormControl) {
  return forms.find((form) => form.controls.includes(field))
}

type PromptWorld = typeof globalThis & { __sesamePromptField?: HTMLInputElement }

export function holdPromptField(field: HTMLInputElement) {
  const world = globalThis as PromptWorld
  world.__sesamePromptField = field
  return () => {
    if (world.__sesamePromptField === field) delete world.__sesamePromptField
  }
}

export function selectedForm(forms = readPageForms().forms): PageForm | 'multiple-matches' | undefined {
  const anchor = (globalThis as PromptWorld).__sesamePromptField
  const prompt = anchor?.isConnected ? anchor : undefined
  const focus = focusedControl() ?? prompt
  const focused = focus && formOfField(forms, focus)
  if (prompt && (!focused || !focused.controls.includes(prompt))) return undefined
  if (focused) return focused
  const candidates = forms.filter((form) => form.kind !== 'none')
  const logins = candidates.filter((form) => form.kind === 'login' || form.kind === 'username')
  const choices = logins.length ? logins : candidates
  return choices.length > 1 ? 'multiple-matches' : choices[0]
}

function parts(form: PageForm) {
  return [form.username, form.email, form.repeatEmail, form.current, ...form.newPasswords]
}

function ownerKey(owner: Owner) {
  if (!(owner instanceof Element)) return owner instanceof Document ? 'document' : 'shadow'
  return JSON.stringify([attribute(owner, 'id'), attribute(owner, 'name'), attribute(owner, 'action').split(/[?#]/, 1)[0]])
}

export function prepareForm(form: PageForm) {
  return {
    owner: form.owner,
    key: ownerKey(form.owner),
    knownInputs: form.knownInputs,
    kind: form.kind,
    fields: parts(form).map((field) => field && ({
      field,
      index: form.controls.indexOf(field),
      type: field.type,
      name: attribute(field, 'name'),
      id: attribute(field, 'id'),
    })),
  }
}

export type PreparedForm = ReturnType<typeof prepareForm>

export function matchesPreparedForm(prepared: PreparedForm, form: PageForm | 'multiple-matches' | undefined) {
  if (!form || form === 'multiple-matches' || form.kind !== prepared.kind || ownerKey(form.owner) !== prepared.key) return false
  if (prepared.owner !== form.owner && prepared.owner.isConnected) return false
  const fields = parts(form)
  return fields.length === prepared.fields.length && prepared.fields.every((previous, index) => {
    const field = fields[index]
    if (!previous || !field) return previous === field
    return (previous.field === field || (!previous.field.isConnected && !prepared.knownInputs.has(field)))
      && previous.index === form.controls.indexOf(field)
      && previous.type === field.type
      && previous.name === attribute(field, 'name')
      && previous.id === attribute(field, 'id')
  })
}
