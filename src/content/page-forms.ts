import { composedParentNode, inputVisibility, isVisibleElement } from '../shared/dom'
import { looksLikeOneTimeCode } from './code-hints'
import { collectFormControls, controlText, focusedControl, labelText, shortText, tokens, type FormControl } from './input-scan'

type Owner = Element | Document | ShadowRoot
type FormKind = 'none' | 'username' | 'login' | 'registration' | 'password-change' | 'ambiguous'

export interface PageForm {
  kind: FormKind
  covered?: boolean
  conflict?: boolean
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
  login: /(?<!\p{L})(?:log ?in|sign ?in|log ?on|sign ?on|logga in|logg inn|log ind|kirjaudu sisään|přihlášení|přihlásit se|prihlásenie|prihlásiť sa|bejelentkezés|belépés|autentificare|conectare|σύνδεση|είσοδος|вхід|pieteikties|pieslēgties|logi sisse|sisene|authenticate|authentication|session|welcome back|connexion|se connecter|iniciar sesi[oó]n|acceder|ingresar|entrar|iniciar sess[aã]o|accedi|anmelden|einloggen|inloggen|zaloguj|prisijungti|prisijungimas|giriş yap|masuk|đăng nhập)(?!\p{L})|войти|вход|увійти|登录|登入|ログイン|サインイン|로그인|تسجيل الدخول|लॉग इन|साइन इन/u,
  next: /\b(?:next|continue|suivant|continuer|siguiente|continuar|avanti|continua|weiter|volgende|dalej|toliau|tęsti|devam|lanjut|tiếp tục)\b|далее|продолжить|下一步|继续|次へ|続行|다음|متابعة|التالي|आगे/,
  signup: /sign ?up|registriert euch|regist(?:er(?!ed(?!\p{L}))|ration|rier(?!t(?:e[nrms]?)?(?!\p{L}))|ru(?!ot(?:as|a|i|os)(?!\p{L})))|inscri(?!t[aeo]?s?(?!\p{L}))|cadast(?!rad[oa]s?(?!\p{L}))|registrarse|registro|(?<!utenti )(?<!già )registrati|registrazione|registracija|zarejestruj|rejestracja|create (?:(?:a|an|your|my|our|new|free|personal|business|online) ){0,4}account|createaccount|join now|crée(?:r|z) (?:(?:un|votre|mon|nouveau) ){0,3}compte|crea(?:r)? (?:(?:una|tu|mi|nueva|la) ){0,3}cuenta|crear contraseña|criar (?:(?:uma|minha|sua|nova) ){0,3}conta|crea(?:re)? (?:(?:un|il|tuo|mio|nuovo) ){0,3}account|konto (?:erstellen|anlegen)|maak (?:een |je |uw |nieuw ){0,3}account|utwórz (?:swoje |nowe )?konto|создать (?:новый )?аккаунт|załóż konto|kayıt ol|daftar|đăng ký|регистра|(?<!已)注册|(?<!已)註冊|新規登録|アカウント作成|회원가입|إنشاء حساب|साइन अप/u,
  fresh: /(?:new|create|reset|set|choose|repeat|retype|change) ?(?:(?:your|a) ?)?(?:pass|pwd|pw)|(?:pass(?:word)?|pwd) ?(?:new|repeat|again)|nouveau mot de passe|nueva contraseña|nova senha|nuova password|neues passwort|nieuw wachtwoord|nowe hasło|naujas slaptažodis|yeni şifre|новый пароль|新密码|新密碼|新しいパスワード|새 비밀번호|كلمة مرور جديدة|नया पासवर्ड/,
  newField: /\bnew\b|\bnouveau\b|\bnueva\b|\bneues\b|\bneues? kennwort\b/,
  repeat: /confirm|repeat|retype|re ?enter|verify|wiederhol|bestätig|répét|repet|repite|pakarto|повтор|подтвер|确认|確認|再入力|확인|تأكيد/,
  current: /(?:current|old|existing) ?(?:pass|pwd|pw)|(?:pass(?:word)?|pwd) ?(?:current|old)|mot de passe actuel|contraseña actual|senha atual|aktuelles passwort|altes passwort|dabartinis slaptažodis|текущий пароль|старый пароль|当前密码|旧密码|現在のパスワード|현재 비밀번호|كلمة المرور الحالية/,
  unrelated: /newsletter|subscri|mailing list|\bsearch\b|query|filter|coupon|promo|voucher|contact|comment|checkout|check out|payment|invite|invitation|refer(?:ral)?|friend|recipient|gift|backup|\brecover(?:y)?\b|emergency|secondary|parent|guardian|billing|shipping|forgot|reset|recherche|buscar|suche|abonn|подпис|поиск|搜索|検索|購読|بحث/,
  accountNumber: /\b(?:account|customer|member|client|workspace|tenant|company)(?: ?(?:id|number|no))?\b/,
  profile: /\b(?:(?:first|given|last|family|sur) ?name|date of birth|birth ?(?:day|date)|dob|bday|prénom|apellido|nachname|vorname|cognome|pavardė)\b/,
  fullName: /(?<!\p{L})(?:(?:full|your|legal|vollständiger|ihr|dein) ?name|nombre completo|nom complet|nome completo|volledige naam|imię i nazwisko|vardas ir pavardė|полное имя|姓名|氏名|성명|الاسم الكامل|पूरा नाम)(?!\p{L})/u,
  terms: /\b(?:terms|tos|conditions|user agreement|nutzungsbedingungen|términos|condiciones|termos|sąlygos)\b/,
  accountLabel: /\b(?:contact|parent)\b/g,
  protectedField: /captcha|verification|security ?code|one ?time|\botp\b|\b(?:cvv|cvc|password|passcode|pwd|passwd)\b|card ?number/,
  cardCode: /\b(?:cvv|cvc|security code)\b/,
  locale: /\b(?:language|lang|locale|idioma|langue|sprache)\b/,
  prefix: /\b(?:country|dial|dialing|calling|prefix)\b/,
  workspace: /\b(?:company|workspace|organization|tenant)\b/,
  otherField: /\b(?:q|code|pin|find|address|city|country|postcode|company|organization|name|display)\b|(?:full|first|last|given|family) ?name/,
}

function normalized(value: string) {
  return value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/i\u0307/g, 'i').replace(/[\s_./-]+/g, ' ')
}

function attribute(element: Element, name: string) {
  return Element.prototype.getAttribute.call(element, name)?.slice(0, 512) ?? ''
}

function description(element: Element) {
  const details = ['name', 'id', 'aria-label', 'title', 'role'].map((key) => attribute(element, key))
  if (element instanceof HTMLFormElement) details.push(attribute(element, 'action').split(/[?#]/, 1)[0])
  return details.join(' ')
}

function fieldHint(field: FormControl, labels: string) {
  return normalized(controlText(field, labels))
}

function identifierScore(field: HTMLInputElement, hint: string, auto = tokens(attribute(field, 'autocomplete'))) {
  if (!['text', 'tel', 'email'].includes(field.type)) return -1
  const qualified = auto.includes('email')
  if (auto.some((token) => !['off', 'on', 'username', 'email', 'tel', 'webauthn'].includes(token)
    && !(qualified && (token === 'work' || token === 'home')) && !token.startsWith('section-'))) return -1
  const purpose = auto.includes('username') ? hint.replace(words.accountLabel, '') : hint
  if (words.unrelated.test(purpose) || words.protectedField.test(hint) || looksLikeOneTimeCode(hint)) return -1
  if (auto.includes('username')) return 4
  if (field.type === 'email' || auto.includes('email')) return 3
  if (words.accountNumber.test(hint) && !words.email.test(hint) && !/user ?name/.test(hint)) {
    return words.workspace.test(hint) && !words.username.test(hint) ? -1 : 1
  }
  if (words.username.test(hint) || field.type === 'tel') return 2
  return words.otherField.test(hint) ? -1 : 0
}

export function isUsernameField(input: HTMLInputElement): boolean {
  return identifierScore(input, fieldHint(input, labelText(input))) > 0
}

const containers = 'section,article,aside,dialog,main,header,footer,nav,[role="dialog"],[role="form"],[role="search"]'

function enclosingForm(element: Element): Element | null {
  let node = element
  for (;;) {
    const owner = Element.prototype.closest.call(node, 'form,[role="form"]')
    if (owner) return owner
    const root = Node.prototype.getRootNode.call(node)
    if (!(root instanceof ShadowRoot)) return null
    node = root.host
  }
}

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
    const form = !element.hasAttribute('form') && enclosingForm(element)
    if (form) return form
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
  submit: string
  password?: HTMLInputElement
  afterCount: number
  unreadSubmits: number
  submitRank: number
  insideSignup: boolean
  buttons: HTMLElement[]
  extraSubmit?: HTMLElement
  soleAction?: string
  loginAction: boolean
  loginSubmit: boolean
  otherAction: boolean
  heading: string
}

function groupFor(groups: Map<Owner, Group>, owner: Owner) {
  let group = groups.get(owner)
  if (!group) {
    group = {
      owner, controls: [], heading: '', submit: '',
      afterCount: 0, unreadSubmits: 0, submitRank: 0, insideSignup: false, buttons: [],
      loginAction: false, loginSubmit: false, otherAction: false,
    }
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

function headingTargets(groups: Map<Owner, Group>) {
  const targets = new Map<Node, Group | null>()
  const named = new Map<Element, Group | null>()
  for (const group of groups.values()) {
    if (group.controls.every((control) => control.type === 'search')) continue
    if (group.owner instanceof Element) {
      const ids = attribute(group.owner, 'aria-labelledby')
      const root = Node.prototype.getRootNode.call(group.owner)
      if (ids && (root instanceof Document || root instanceof ShadowRoot)) {
        for (const id of new Set(ids.split(/\s+/))) {
          const label = root.getElementById(id)
          if (label) named.set(label, named.has(label) ? null : group)
        }
      }
    }
    let node: Node | null = composedParentNode(group.controls[0])
    while (node) {
      if (targets.get(node) === null) break
      targets.set(node, targets.has(node) ? null : group)
      node = composedParentNode(node)
    }
  }
  return { targets, named }
}

function headingGroup(heading: HTMLElement, targets: Map<Node, Group | null>) {
  const parent = composedParentNode(heading)
  for (let node = parent; node; node = composedParentNode(node)) {
    if (!targets.has(node)) {
      if (node instanceof Element && node.matches('section,article,aside,nav,dialog,[role="dialog"]')) break
      continue
    }
    const group = targets.get(node)
    if (!group || node === parent) return group
    const position = heading.compareDocumentPosition(group.controls[0])
    if (!(position & Node.DOCUMENT_POSITION_DISCONNECTED) && (position & Node.DOCUMENT_POSITION_FOLLOWING)) return group
    break
  }
}

const MAX_FORM_BUTTONS = 8
const MAX_PAGE_BUTTONS = 64

function isSubmit(button: HTMLElement) {
  return (button instanceof HTMLButtonElement || button instanceof HTMLInputElement) && button.type === 'submit'
}

function readActions(
  buttons: HTMLElement[], groups: Map<Owner, Group>, containerOf: (element: Element) => Owner,
  passwordOffsets: Map<HTMLInputElement, number>, anchor?: HTMLInputElement | null,
) {
  const owners = new Map<Node, Owner>()
  for (const [index, button] of buttons.entries()) {
    const form = button instanceof HTMLButtonElement || button instanceof HTMLInputElement ? button.form : null
    const parent = button.parentNode
    let owner = form ?? (parent && owners.get(parent))
    if (!owner) {
      owner = containerOf(button)
      if (parent) owners.set(parent, owner)
    }
    const group = groups.get(owner)
    if (!group) continue
    const after = group.password && index >= (passwordOffsets.get(group.password) ?? buttons.length)
    if (after && isSubmit(button)) group.unreadSubmits++
    if (after && group.afterCount < MAX_FORM_BUTTONS) {
      group.buttons.splice(group.afterCount++, 0, button)
      if (group.buttons.length > MAX_FORM_BUTTONS) group.buttons.pop()
    } else if (group.buttons.length < MAX_FORM_BUTTONS) {
      group.buttons.push(button)
    } else if (!group.password && !group.extraSubmit && isSubmit(button)) {
      group.extraSubmit = button
    }
  }
  const pending = Array.from(groups.values()).filter(group => group.buttons.length)
  if (buttons.length > MAX_PAGE_BUTTONS) {
    const focus = anchor ?? focusedControl()
    const active = focus && groups.get(focus.form ?? containerOf(focus))
    const priority = (group: Group) => group === active ? 2 : Number(Boolean(group.password))
    pending.sort((a, b) => priority(b) - priority(a))
  }
  let count = 0
  for (const group of pending) {
    for (const [index, button] of group.buttons.entries()) {
      if (++count > MAX_PAGE_BUTTONS) return
      const after = index < group.afterCount
      if (after && isSubmit(button)) group.unreadSubmits--
      readAction(button, group, after)
    }
    if (group.extraSubmit && !group.submit) {
      if (++count > MAX_PAGE_BUTTONS) return
      readAction(group.extraSubmit, group, false)
    }
  }
}

function readAction(button: HTMLElement, group: Group, afterPassword: boolean) {
  const native = button instanceof HTMLButtonElement || button instanceof HTMLInputElement
  const text = button instanceof HTMLInputElement ? attribute(button, 'value') : shortText(button)
  const action = normalized(text + ' ' + attribute(button, 'aria-label'))
  const login = words.login.test(action)
  const signup = words.signup.test(action)
  const fresh = words.fresh.test(action)
  const unrelated = words.unrelated.test(action)
  if (!login && !signup && !fresh && !unrelated && !words.next.test(action)) return
  if (button.closest('a,[role="link"],[contenteditable]')) return
  if (native && button.hasAttribute('formaction') && button.form
    && attribute(button, 'formaction') !== attribute(button.form, 'action')) return
  if (!isVisibleElement(button)) return
  group.soleAction = group.soleAction === undefined ? action : ''
  if (login) group.loginAction = true
  if (signup || unrelated || fresh) group.otherAction = true
  if (!isSubmit(button)) return
  if (login && !signup) group.loginSubmit = true
  const explicit = attribute(button, 'type').toLowerCase() === 'submit'
  const rank = afterPassword ? (signup || fresh ? 4 : login ? 3 : 2) : Number(explicit)
  if (group.submit && group.submitRank >= rank) return
  group.submit = action
  group.submitRank = rank
}

export function readPageForms(anchor?: HTMLInputElement | null) {
  const labels = new Map<Node, Map<string, HTMLLabelElement[]>>()
  const headings: HTMLElement[] = []
  const buttons: HTMLElement[] = []
  const passwordOffsets = new Map<HTMLInputElement, number>()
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
        if (element instanceof HTMLInputElement && element.type === 'password') passwordOffsets.set(element, buttons.length)
        if (element.type === 'submit' || element.type === 'button') buttons.push(element)
      } else if (!(element instanceof HTMLFormElement) && element.role === 'button' && element instanceof HTMLElement) {
        buttons.push(element)
      } else if ((name === 'legend' || name[0] === 'h') && (element instanceof HTMLHeadingElement || element instanceof HTMLLegendElement)) {
        headings.push(element)
      }
    },
  })
  const groups = new Map<Owner, Group>()
  const forms: PageForm[] = []
  const inputs: HTMLInputElement[] = []
  if (scan.truncated) return { forms, inputs, scan }
  const scope = anchor?.form && !headings.some((heading) => !heading.closest('form')) ? anchor.form : null
  const hintFor = (input: FormControl) => {
    const bound = input.id.length <= 512 ? labels.get(input.getRootNode())?.get(input.id) : undefined
    const wrapping = input.closest('label')
    const errorId = attribute(input, 'aria-errormessage')
    const texts = bound?.map((label) => shortText(label, errorId)) ?? []
    if (wrapping && !bound?.includes(wrapping)) texts.push(shortText(wrapping, errorId))
    return fieldHint(input, texts.join(' '))
  }
  const covered = new Set<FormControl>()
  const visible: FormControl[] = []
  for (const control of scan.controls) {
    if (scope && control.form && control.form !== scope) continue
    if (control instanceof HTMLInputElement) {
      if (control.type === 'button' || control.type === 'submit') continue
      const visibility = inputVisibility(control)
      if (visibility === 'hidden') continue
      if (visibility === 'covered') {
        if (!['text', 'email', 'tel', 'password'].includes(control.type)) continue
        covered.add(control)
      } else inputs.push(control)
      if (control.type === 'checkbox' && !words.terms.test(hintFor(control))) continue
      if (!['text', 'email', 'tel', 'number', 'search', 'password', 'url', 'date', 'checkbox'].includes(control.type)) continue
    } else if (control.disabled || (control instanceof HTMLTextAreaElement && control.readOnly)
      || !isVisibleElement(control)) continue
    visible.push(control)
  }
  const containerOf = formlessContainers(visible)
  for (const control of visible) {
    const group = groupFor(groups, control.form ?? containerOf(control))
    group.controls.push(control)
    if (control instanceof HTMLInputElement && control.type === 'password') group.password = control
  }
  if (buttons.length && groups.size) readActions(buttons, groups, containerOf, passwordOffsets, anchor)
  const { targets, named } = headingTargets(headings.length ? groups : new Map())
  for (const heading of headings) {
    const owner = enclosingForm(heading)
    const group = owner ? groups.get(owner)
      : named.has(heading) ? named.get(heading)
        : groups.get(containerOf(heading)) ?? headingGroup(heading, targets)
    if (!group || group.heading.length >= 512 || !isVisibleElement(heading)) continue
    const text = normalized(shortText(heading))
    group.heading += ' ' + text
    if (owner && words.signup.test(text) && !(words.login.test(text) && group.loginSubmit)) group.insideSignup = true
  }
  const knownInputs = new WeakSet(scan.inputs)
  for (const group of groups.values()) {
    const form = readGroup(group, knownInputs, hintFor, covered)
    if (covered.size) {
      form.covered = parts(form).some((field) => field && covered.has(field))
      if (!form.covered) form.controls = form.controls.filter((field) => !covered.has(field))
    }
    forms.push(form)
    separateLoginFieldsets(form, forms)
  }
  return { forms, inputs, scan }
}

function repeatLabel(text: string) {
  return /^(?:(?:once|enter it) )?again[.:!?]?$/.test(normalized(text).trim())
}

function passwordRole(input: HTMLInputElement, auto: string[], hint: string) {
  if (auto.some((token) => token.startsWith('cc-') || token === 'one-time-code')
    || looksLikeOneTimeCode(hint, auto.includes('current-password')) || words.cardCode.test(hint)) return 'other'
  if ((input.getAttribute('autocomplete')?.length ?? 0) > 512) return 'ambiguous'
  const fresh = auto.includes('new-password') || words.fresh.test(hint) || words.newField.test(hint)
    || words.signup.test(hint) || words.repeat.test(hint)
    || (hint.includes('again') && (repeatLabel(labelText(input))
      || ['aria-label', 'placeholder', 'title'].some(key => repeatLabel(attribute(input, key)))))
  const current = auto.includes('current-password') || words.current.test(hint)
  if (fresh && current) return 'ambiguous'
  if (fresh) return 'new'
  return current ? 'current' : 'unspecified'
}

type HintFor = (input: FormControl) => string

function declaredIdentifier(input: HTMLInputElement) {
  return input.type === 'email' || tokens(input.autocomplete).some((token) => ['username', 'email', 'tel'].includes(token))
}

function signupDetail(input: HTMLInputElement, hint: string, auto: string[]) {
  if (input.type === 'checkbox') return words.terms.test(hint)
  return auto.some((token) => ['given-name', 'family-name', 'bday', 'bday-day', 'bday-month', 'bday-year'].includes(token))
    || (!auto.includes('username') && words.profile.test(hint))
}

function loginCompanion(control: FormControl, identifier: HTMLInputElement, hintFor: HintFor) {
  if (control === identifier) return true
  const hint = hintFor(control)
  const auto = tokens(control.autocomplete)
  if (words.unrelated.test(hint) || looksLikeOneTimeCode(hint) || words.protectedField.test(hint)
    || words.profile.test(hint) || words.terms.test(hint) || words.signup.test(hint)
    || auto.some((token) => !['on', 'off', 'language', 'tel-country-code'].includes(token))) return false
  const declared = tokens(identifier.autocomplete).includes('username')
  if (control instanceof HTMLSelectElement) {
    return declared || words.locale.test(hint) || (identifier.type === 'tel' && words.prefix.test(hint))
  }
  if (!(control instanceof HTMLInputElement) || !['text', 'number'].includes(control.type)) return false
  if (words.workspace.test(hint)) return true
  return declared && identifierScore(control, hint, auto) <= 0 && !/\b(?:code|pin|address|postal|zip)\b/.test(hint)
}

function readGroup(
  group: Group, knownInputs: WeakSet<HTMLInputElement>, hintFor: HintFor, covered: Set<FormControl>,
): PageForm {
  const { owner, controls } = group
  const form: PageForm = { owner, controls, knownInputs, kind: 'none', newPasswords: [] }
  const passwords: HTMLInputElement[] = []
  const identifiers: { input: HTMLInputElement; score: number; index: number; email: boolean; repeat: boolean }[] = []
  const details = owner instanceof Element ? normalized(description(owner)) : ''
  const submit = group.submit || group.soleAction || ''
  const heading = group.heading
  const context = details + ' ' + heading + ' ' + submit
  let currentCount = 0
  let freshCount = 0
  const directLogin = words.login.test(details) || words.login.test(group.password ? submit : group.submit)
  const loginHeading = words.login.test(heading)
  let profile = false
  let hasName = false
  for (const [index, input] of controls.entries()) {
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
      if (signupDetail(input, hint, auto)) {
        profile = true
        continue
      }
      if (group.password && input.type === 'text' && !declaredIdentifier(input) && (auto.includes('name')
        || words.fullName.test(hint) || /^(?:name ?)+$/.test(hint.trim()))) {
        hasName = true
        if (controls.length === 2 && (directLogin || loginHeading || group.loginAction)
          && identifierScore(input, hint.replace(/\bname\b/g, ''), auto.filter(token => token !== 'name')) >= 0) {
          identifiers.push({ input, score: 0, index, email: false, repeat: false })
        }
        continue
      }
      const score = identifierScore(input, hint, auto)
      if (score < 0) continue
      const email = input.type === 'email' || auto.includes('email') || words.email.test(hint)
      identifiers.push({ input, score, index, email, repeat: email && words.repeat.test(hint) })
    }
  }
  const markedCurrent = form.current && tokens(form.current.autocomplete).includes('current-password')
  const currentLogin = markedCurrent && group.loginSubmit
  if (hasName && identifiers.some(item => item.score >= 2)) profile = true
  const signupAction = words.signup.test(details) || words.fresh.test(submit) || (!currentLogin && words.signup.test(submit))
  const signupHeading = words.signup.test(heading)
  const unmarked = passwords.length === 1 && !freshCount && !currentCount
  const loginEvidence = directLogin || loginHeading || group.loginAction
  const incomplete = group.unreadSubmits > 0 && !group.loginSubmit
  if ((unmarked && !signupAction && (incomplete || (profile && loginEvidence)))
    || (group.insideSignup && passwords.length === 1 && !markedCurrent && loginEvidence)) {
    form.conflict = true
    return form
  }
  const sharedEntry = (!passwords.length || currentLogin) && loginHeading
  const registration = signupAction || words.fresh.test(details) || words.fresh.test(heading) || (unmarked && profile)
    || (signupHeading && !sharedEntry && !directLogin)
  const login = passwords.length === 1 && !freshCount && !registration
  const section = login ? passwords[0].closest('fieldset') : null
  const local = section && identifiers.filter((item) => section.contains(item.input))
  const candidates = local?.length ? local : identifiers
  const primary = candidates.filter((item) => !item.repeat && (item.score || candidates.length === 1))
  const position = controls.indexOf(passwords[0])
  const best = primary.reduce<typeof primary[number] | undefined>((top, item) =>
    !top || item.score > top.score || (item.score === top.score && item.index < position) ? item : top, undefined)
  const signIn = directLogin || loginHeading || Boolean(group.loginAction && best && declaredIdentifier(best.input))
  if (login && controls.length === 2 && covered.has(passwords[0]) && best && !covered.has(best.input) && best.score >= 2
    && !loginEvidence && words.next.test(submit) && !words.unrelated.test(context)
    && !profile && !signupHeading && !group.otherAction
    && !tokens(best.input.autocomplete).some(token => token === 'home' || token === 'work')) {
    form.kind = 'username'
    form.username = best.input
    return form
  }
  if (!passwords.length) {
    if (profile || (!submit && group.otherAction && !group.loginAction)) return form
    const address = normalized(location.pathname?.slice(0, 512) ?? '')
    if (!best || (!best.score && !signIn) || registration || words.unrelated.test(context)) return form
    if (controls.length > 1) {
      if (!signIn) return form
      const companions = declaredIdentifier(best.input) && controls.every((control) => loginCompanion(control, best.input, hintFor))
      const looseInputs = !(owner instanceof HTMLFormElement) && !tokens(best.input.autocomplete).includes('username')
        && primary.length === 1 && controls.every((control) =>
          control instanceof HTMLInputElement && !tokens(control.autocomplete).includes('one-time-code'))
      if (!companions && !looseInputs) return form
    }
    if (!signIn && !words.login.test(address)) {
      if (!words.next.test(submit) || tokens(best.input.autocomplete).some((token) => token === 'home' || token === 'work')) return form
    }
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
