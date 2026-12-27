import { emailFirst, login, signup, unrelated, type FormCase } from './cases'

const email = '<input type="email">'
const password = '<input type="password">'
const pair = email + password
const next = '<button>Continue</button>'
const languages = ['English', 'Deutsch', 'Español', 'Français', 'Italiano', 'Lietuvių', 'Polski', 'Português']
const languageButtons = languages.map(language => `<button type="button">${language}</button>`)
const signIn = '<button>Log in</button>'
const heading = '<h1>Create an account</h1>'
const header = `<div>${heading}</div>`
const card = `<section>${header}<div><form>${pair}${next}</form></div></section>`
const register = '<button type="submit">Create account</button>'
const buttons = ['<button>Show</button>', '<button><svg></svg></button>', next, signIn, next + signIn, '<button>Search</button>']
const signupWords = [
  ['de', 'Registriere dich'], ['de', 'Jetzt registrieren'], ['lt', 'Registruokis'], ['lt', 'Registruokitės'],
  ['de', 'Registriert euch'], ['fr', 'Inscrivez-vous'], ['es', 'Inscribirse'], ['pt', 'Cadastre-se'], ['pt', 'Cadastramento'],
]
const returning = [
  ['en', 'Registered customers'], ['de', 'Bereits registriert'], ['fr', 'Déjà inscrite'], ['pt', 'Já cadastrado'],
  ['es', 'Ya inscrito'], ['it', 'Utenti registrati'],
  ['lt', 'Jau užsiregistruotas'], ['zh', '已注册'], ['zh', '已註冊'],
]
const fullNames = [
  ['en', 'Full name'], ['en', 'Your name'], ['de', 'Vollständiger Name'], ['es', 'Nombre completo'],
  ['fr', 'Nom complet'], ['pt', 'Nome completo'], ['lt', 'Vardas ir pavardė'],
]

function registration(name: string, html: string, lang = 'en') {
  return signup(name, lang, html, ['registration', 'registration'], 0, [1])
}

export const formIntent: FormCase[] = [
  ...buttons.map(before => registration(`signup after ${before}`, `<form>${pair}${before}${register}</form>`)),
  registration('an earlier signup submit and only a toggle after the password',
    `<form>${register}${pair}<button>Show</button></form>`),
  registration('new password after a generic submit', `<form>${pair}<button>Show</button><button>Set password</button></form>`),
  unrelated('unmarked password with more submits than can be checked', 'en',
    `<form>${pair}${next.repeat(20)}${register}</form>`, [null, null]),
  login('a login submit after Continue wins over an outside heading', 'en',
    `${heading}<form>${pair}${next}${signIn}</form>`),
  login('hidden signup after a login submit', 'en', `<form>${pair}${signIn}<button hidden>Sign up</button></form>`),
  ...['action="/login"', 'name="login"', ''].map(attributes =>
    unrelated(`inside signup heading conflicts with ${attributes || 'login submit'}`, 'en',
      `<form ${attributes}>${heading}${pair}${attributes ? next : signIn}</form>`, [null, null])),
  login('shared heading with a login submit and unmarked password', 'en',
    `<form><h1>Log in or create an account</h1>${pair}${signIn}</form>`),
  unrelated('a shared heading and login address without a login submit', 'en',
    `<form action="/login"><h1>Log in or create an account</h1>${pair}${next}</form>`, [null, null]),
  login('current password with a login submit under a signup heading', 'en',
    `<form>${heading}${email}<input type="password" autocomplete="current-password">${signIn}</form>`),
  registration('a signup card with separate header and content', card),
  login('a signup offer in the preceding section leaves the customer login alone', 'en',
    `<main><section>${heading}<a href="/register">Get started</a></section>
      <section><h2>Existing customers</h2><form>${pair}${next}</form></section></main>`),
  unrelated('a sign in heading in the preceding section leaves a separate email alone', 'en',
    `<section><h2>Sign in</h2></section><section><form>${email}</form></section>`, ['identity']),
  emailFirst('an email step explicitly named by the preceding section', 'en',
    `<section><h2 id="account">Sign in</h2></section>
      <section><form aria-labelledby="account">${email}<button>Submit</button></form></section>`),
  emailFirst('an explicitly named email step above a newsletter', 'en',
    `<section><h2 id="account">Sign in</h2></section>
      <section><form aria-labelledby="account">${email}<button>Submit</button></form></section>
      <footer><form>${email}<button>Subscribe</button></form></footer>`, ['username', 'identity']),
  unrelated('a matching heading id in another root does not label the email step', 'en',
    `<section><h2 id="account">Sign in</h2></section>
      <account-box><template shadowrootmode="open"><form aria-labelledby="account">${email}<button>Submit</button></form></template></account-box>`,
    ['identity']),
  emailFirst('an explicitly named sign-in and newsletter inside one shadow root', 'en',
    `<account-box><template shadowrootmode="open">
      <section><h2 id="account">Sign in</h2></section>
      <section><form aria-labelledby="account">${email}<button>Submit</button></form></section>
      <footer><form>${email}<button>Subscribe</button></form></footer>
    </template></account-box>`, ['username', 'identity']),
  emailFirst('a form label for a component email in a separate section', 'en',
    `<section><h2 id="account">Sign in</h2></section>
      <section><form aria-labelledby="account">
        <email-field><template shadowrootmode="open">${email}</template></email-field>
        <button>Submit</button></form></section>`),
  emailFirst('seven language options and Continue before a hidden submit', 'en',
    `<form>${email}${languageButtons.slice(0, 7).join('')}
      <button type="button">Continue</button><button hidden>Submit</button></form>`),
  emailFirst('an email step with language buttons before Continue', 'en',
    `<form>${email}${languageButtons.join('')}${next}</form>`),
  unrelated('a subscription with language buttons before Subscribe', 'en',
    `<form>${email}${languageButtons.join('')}<button>Subscribe</button></form>`, ['identity']),
  login('a login beside a signup card with a separate header', 'en',
    `${card}<section><div><h2>Sign in</h2></div><div><form>${pair}${next}</form></div></section>`,
    ['registration', 'registration', 'login', 'login'], 2, 3),
  login('a later heading in its own wrapper stays separate', 'en', `<div><form>${pair}${next}</form></div>${header}`),
  ...signupWords.map(([lang, text]) => registration(`signup with ${text}`, `<form>${pair}<button>${text}</button></form>`, lang)),
  ...['userregister', 'accountregistration', 'registrierungsseite', 'preinscription', 'cadastrocliente'].map(id =>
    registration(`signup with id ${id}`, `<form id="${id}">${pair}${next}</form>`)),
  registration('signup with registerpassword', `<form>${email}<input type="password" name="registerpassword">${next}</form>`),
  ...returning.map(([lang, text]) => login(`returning users under ${text}`, lang,
    `<form><h1>${text}</h1>${pair}${signIn}</form>`)),
  ...fullNames.map(([lang, text]) => signup(`signup by full name label ${text}`, lang,
    `<form><label>${text}<input></label>${pair}${next}</form>`, [null, 'registration', 'registration'], 1, [2])),
  ...['name="name"', 'autocomplete="name"'].flatMap(attribute => [
    signup(`signup by ${attribute} beside email`, 'en', `<form><input ${attribute}>${pair}${next}</form>`,
      [null, 'registration', 'registration'], 1, [2]),
    login(`login with only ${attribute} and password`, 'en', `<form><input ${attribute}>${password}${signIn}</form>`),
  ]),
  ...['Once again', 'Again', 'Enter it again'].map(text =>
    registration(`repeat password labelled ${text}`, `<form>${email}<label>${text}${password}</label></form>`)),
  registration('repeat label beside a password placeholder',
    `<form>${email}<label>Again<input type="password" placeholder="Password"></label></form>`),
  ...['Sign in again', 'Try again.', 'Password incorrect. Try again.', '<span role="alert">Again</span>'].map(text =>
    login(`login password with ${text}`, 'en', `<form>${email}<label>${password}${text}</label></form>`)),
  ...['Next', 'Continue'].map(action => emailFirst(`email before covered password with ${action}`, 'en',
    `<form>${email}<div style="position:relative">${password}<div style="position:absolute;inset:0;background:white"></div></div>
      <button>${action}</button></form>`, ['username', null])),
  login('a named image leaves the document walker and hit test usable', 'en',
    `<img name="createTreeWalker"><img name="elementFromPoint"><form>${pair}${signIn}</form>`),
  { ...login('named image leaves focus on the second login', 'en',
    `<img name="activeElement"><form>${pair}</form><form>${pair}</form>`, ['login', 'login', 'login', 'login'], 2, 3), focus: 2 },
]
