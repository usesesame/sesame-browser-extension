import { emailFirst, login, signup, type FormCase, type Prompt } from './cases'

const email = '<input type="email" autocomplete="username">'
const password = '<input type="password" autocomplete="current-password">'
const pair = email + password
const submit = '<button type="submit">Sign in</button>'
const returning = `<form><h2>Registered customers</h2>${pair}${submit}</form>`
const register = '<form><h2>Register</h2><input type="email"><input type="password"><button>Submit</button></form>'
const sections = `<main role="form"><section>${email}</section><section>${password}</section>${submit}</main>`
const component = (field: string) => `<form-field><template shadowrootmode="open">${field}</template></form-field>`
const components = `<form><h1>Sign in</h1>${component(email)}${component(password)}${submit}</form>`
const picker = '<label>Language<select name="language"><option>English</option></select></label>'
const search = '<header><form role="search"><input type="search"></form></header>'
const newsletter = '<aside><form><h2>Newsletter</h2><input type="email"><button>Subscribe</button></form></aside>'
const passcode = `<form>${email}<label>Passcode${password}</label>${submit}</form>`
const researcher = `<form><input name="researcherId" autocomplete="username">${password}${submit}</form>`

const quantityRow = '<tr><td>Bay</td><td><label>Quantity<input type="number" name="quantity"></label></td><td>North</td></tr>'
export const editableTable = `<form>${pair}${submit}</form><form><table><tbody>${quantityRow.repeat(1000)}</tbody></table></form>`

const states = [
  ['fr', 'Déjà inscrit', 'Inscription'],
  ['de', 'Bereits registriert', 'Registrieren'],
  ['es', 'Usuario registrado', 'Registrarse'],
  ['it', 'Utente registrato', 'Registrati'],
  ['pl', 'Zarejestrowany użytkownik', 'Zarejestruj się'],
]

const actions = [
  ['tr', 'GİRİŞ YAP'], ['sv', 'Logga in'], ['nb', 'Logg inn'], ['da', 'Log ind'],
  ['fi', 'Kirjaudu sisään'], ['cs', 'Přihlásit se'], ['sk', 'Prihlásiť sa'], ['hu', 'Bejelentkezés'],
  ['ro', 'Autentificare'], ['el', 'Σύνδεση'], ['uk', 'Вхід'], ['lv', 'Pieteikties'],
  ['et', 'Logi sisse'], ['en', 'Sign on'],
]

function stepWithExtra(name: string, extra: string, identifier: string, prompt: Prompt[] = ['username']) {
  return emailFirst(name, 'en', `<form><h1>Sign in</h1>${extra}${identifier}${submit}</form>`, prompt, prompt.length - 1)
}

export const signInVariants: FormCase[] = [
  login('registered customers with an unmarked password', 'en',
    `<form><h2>Registered customers</h2>${email}<input type="password" name="password">${submit}</form>`),
  login('registered customers and a current password', 'en', returning),
  login('registered customers in a legend', 'en',
    `<form><fieldset><legend>Already registered? Sign in</legend>${pair}${submit}</fieldset></form>`),
  login('registered customers with a signup link in the heading', 'en',
    `<form><h2>Not registered yet? <a href="/register">Create account</a></h2>${pair}${submit}</form>`),
  login('registered users beside a register form', 'en', returning + register,
    ['login', 'login', 'registration', 'registration']),
  ...states.map(([lang, state, action]) => login(`${state} beside ${action}`, lang,
    `<form><h2>${state}</h2>${pair}</form><form><h2>${action}</h2><input type="email"><input type="password"></form>`,
    ['login', 'login', 'registration', 'registration'])),
  ...[0, 1, undefined].map(focus => ({
    ...login(`one form role across sections with focus ${focus ?? 'outside'}`, 'en', sections), focus,
  })),
  ...[0, 1].map(focus => ({
    ...login(`one native form across open components with focus ${focus}`, 'en', components), focus,
  })),
  login('one form role across open components beside a newsletter', 'en',
    `<div role="form">${component(email)}${component(password)}</div>${newsletter}`, ['login', 'login', 'identity']),
  { ...login('independent login forms with one split across components', 'en',
    `${components}<form>${pair}</form>`, ['login', 'login', 'login', 'login']), focus: 0 },
  stepWithExtra('language menu beside an explicit username', picker, '<input autocomplete="username">'),
  stepWithExtra('language menu beside a login email', picker, email),
  stepWithExtra('company identifier beside an explicit username', '<label>Company ID<input name="company"></label>',
    '<input autocomplete="username">', [null, 'username']),
  stepWithExtra('company identifier beside a login email', '<input name="company">', email, [null, 'username']),
  stepWithExtra('workspace beside a username', '<input name="workspace">', email, [null, 'username']),
  stepWithExtra('phone country prefix beside a login phone',
    '<select name="country"><option>+370</option></select>', '<input type="tel" autocomplete="username">'),
  emailFirst('a language menu on a login beside checkout, contact and signup', 'en',
    `<form>${picker}${email}${submit}</form><form id="checkout">${picker}${email}${submit}</form>
     <form id="contact">${picker}${email}${submit}</form>
     <form><h1>Register</h1>${picker}${email}<button type="button">Sign in</button></form>`,
    ['username', 'identity', 'identity', 'identity']),
  emailFirst('a passkey submit before sign in', 'en',
    `<form>${email}<button type="submit">Use a passkey</button>${submit}</form>`),
  emailFirst('a login with a button action', 'en', `<form>${email}<button type="button">Sign in</button></form>`),
  emailFirst('a login with a button action in a form role', 'en',
    `<div role="form">${email}<button type="button">Sign in</button></div>`),
  emailFirst('a login with an accessible button role', 'en', `<form>${email}<div role="button" tabindex="0">Sign in</div></form>`),
  emailFirst('a provider before login beside signup and recovery actions', 'en',
    `<form>${email}<button type="submit">Use a provider</button>${submit}</form>
     <form>${email}<button type="button">Register</button></form>
     <form>${email}<button type="button">Reset password</button></form>`, ['username', 'identity', 'identity']),
  { ...emailFirst('a login button beside a recovery action on a login path', 'en',
    `<form>${email}<button type="button">Sign in</button></form>
    <form>${email}<button type="button">Recover account</button></form>
    <form>${email}<button type="button">Register</button></form>`, ['username', 'identity', 'identity']), path: '/login' },
  login('current password with a shared heading and explicit login action', 'en',
    `<form><h1>Sign in or create an account</h1>${pair}${submit}</form>`),
  login('current password with a signup alternative first', 'en',
    `<form>${pair}<button type="submit" name="mode" value="register">Create account</button>${submit}</form>`),
  ...[0, 1].map(focus => ({ ...login(`declared researcher identifier with focus ${focus}`, 'en', researcher), focus })),
  ...[0, 1].map(focus => ({ ...login(`current passcode with focus ${focus}`, 'en', passcode), focus })),
  ...['Parent', 'Contact'].map(label => login(`${label} email as the declared username`, 'en',
    `<form><label>${label} email${email}</label>${password}${submit}</form>`)),
  ...['work', 'home'].map(place => emailFirst(`${place} email as a sign in step`, 'en',
    `<form><h1>Sign in</h1><input type="email" autocomplete="${place} email">${submit}</form>`)),
  { ...emailFirst('work email on a login path', 'en',
    `<form><h1>Sign in</h1><input type="email" autocomplete="work email">${submit}</form>`), path: '/login' },
  login('declared passcode beside separate one time and SMS passcodes', 'en',
    `${passcode}<form><input type="password" autocomplete="one-time-code"></form>
    <form><label>SMS passcode${password}</label></form>`, ['login', 'login', 'code', null]),
  emailFirst('local sign in heading beside a header search', 'en',
    `${search}<main><h1>Sign in</h1><form>${email}</form></main>`, [null, 'username'], 1),
  emailFirst('local sign in heading with a generic action beside a search', 'en',
    `${search}<main><h1>Sign in</h1><form>${email}<button>Proceed</button></form></main>`, [null, 'username'], 1),
  emailFirst('local sign in heading beside a newsletter', 'en',
    `<section><h1>Sign in</h1><form>${email}</form></section>${newsletter}`, ['username', 'identity']),
  ...actions.map(([lang, action]) => emailFirst(`email step with ${action}`, lang,
    `<form>${email}<button>${action}</button></form>`)),
  { ...emailFirst('Swedish heading with a localized path', 'sv',
    `<form><h1>Logga in</h1>${email}<button>Fortsätt</button></form>`), path: '/logga-in' },
  { ...signup('registered account alternative beside signup with focus', 'en', returning + register,
    ['login', 'login', 'registration', 'registration'], 2, [3]), focus: 2 },
]
