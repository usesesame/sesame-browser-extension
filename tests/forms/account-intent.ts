import { emailFirst, login, signup, unrelated, type FormCase } from './cases'

const email = '<input type="email">'
const password = '<input type="password">'
const pair = email + password
const user = '<input autocomplete="username">'
const next = '<button>Continue</button>'
const newPassword = '<input type="password" autocomplete="new-password">'
const component = (field: string) => `<form-field><template shadowrootmode="open">${field}</template></form-field>`
const signupButtons = [
  ['en', 'Create your account'], ['en', 'Create my account'], ['en', 'Create a new account'],
  ['en', 'Create a free account'], ['de', 'Neues Konto anlegen'], ['fr', 'Créer votre compte'],
  ['es', 'Crear mi cuenta'], ['pt', 'Criar uma nova conta'], ['it', 'Crea il tuo account'],
]
const profileFields = [
  '<input autocomplete="given-name">', '<input name="last_name">', '<input type="date" name="birthDate">',
  '<label><input type="checkbox" required>I agree to the terms</label>',
]
const errorLabels = [
  '<span role="alert">Verify the password.</span>', '<span aria-live="polite">Please confirm.</span>',
  '<span id="error">Confirm the old password.</span>', 'Try again.',
]

export const accountIntent: FormCase[] = [
  login('a shop login beside an account heading in another column', 'en',
    `<main><div><form>${pair}<button>Sign in</button></form></div><div><h2>Create an account</h2></div></main>`),
  login('a login form name wins over a page heading', 'en',
    `<h1>Create an account</h1><form name="login">${pair}${next}</form>`),
  login('a login action wins over a page heading', 'en',
    `<h1>Create an account</h1><form action="/login">${pair}${next}</form>`),
  login('a heading in a separate column does not name the only form', 'en',
    `<div><form>${pair}${next}</form></div><div><h2>Create an account</h2></div>`),
  login('a username follows an account ID', 'en',
    `<form><label>Account ID<input></label><label>Username<input></label>${password}</form>`, [null, 'login', 'login'], 1, 2),
  ...['Customer number', 'Member ID', 'Client no', 'Membership number', 'Account number'].map(label =>
    login(`${label} is the only name for the account`, 'en',
      `<form><label>${label}<input></label>${password}<button>Log in</button></form>`)),
  login('a username follows a customer number', 'en',
    `<form><label>Customer number<input></label><label>Username<input></label>${password}<button>Log in</button></form>`,
    [null, 'login', 'login'], 1, 2),
  login('a company ID stays empty beside a user ID', 'en',
    `<form><label>Company ID<input></label><label>User ID<input></label>${password}<button>Log in</button></form>`,
    [null, 'login', 'login'], 1, 2),
  login('the nearest of two email fields before the password wins', 'en',
    `<form>${email}${pair}${email}</form>`, [null, 'login', 'login', null], 1, 2),
  ...signupButtons.map(([lang, text]) => signup(`registration by ${text}`, lang,
    `<form>${pair}<button>${text}</button></form>`, ['registration', 'registration'], 0, [1])),
  signup('a sole signup action without submission', 'en',
    `<form>${pair}<button type="button">Create your account</button></form>`, ['registration', 'registration'], 0, [1]),
  signup('an account creation button wins over a login form name', 'en',
    `<form name="login">${pair}<button>Create my account</button></form>`, ['registration', 'registration'], 0, [1]),
  signup('create your account with full profile and continue', 'en',
    `<form><h1>Create your account</h1><input name="firstName"><input name="lastName">${pair}${next}</form>`,
    [null, null, 'registration', 'registration'], 2, [3]),
  ...profileFields.map(field => signup(`signup by ${field}`, 'en',
    `<form>${field}${pair}${next}</form>`, [null, 'registration', 'registration'], 1, [2])),
  unrelated('conflicting signup fields and login action on an unmarked password', 'en',
    `<form><input autocomplete="given-name">${pair}<button>Sign in</button></form>`, [null, null, null]),
  signup('separate components in a signup', 'en',
    `<form>${component(email)}${component(newPassword)}${component(newPassword)}</form>`,
    ['registration', 'registration', 'registration'], 0, [1, 2]),
  {
    name: 'separate components in a password change', lang: 'en',
    html: `<div role="form">${component('<input type="password" autocomplete="current-password">')}
      ${component(newPassword)}${component(newPassword)}</div>`,
    offers: 'password-change', prompt: [null, null, null],
    writes: { login: 'signup-or-password-change', stored: 0, generated: [1, 2] },
  },
  ...['auto', 'scroll'].map(overflow => signup(`repeat password below a scrolling ${overflow} panel`, 'en',
    `<form style="overflow:${overflow};height:80px">${email}${newPassword}<div style="height:300px"></div>${newPassword}</form>`,
    ['registration', 'registration', 'registration'], 0, [1, 2])),
  login('a field can be hit through its own label', 'en',
    `<form>${email}<div style="position:relative;width:160px"><input id="pass" type="password" style="width:140px">
      <label for="pass" style="position:absolute;inset:0">Password</label></div></form>`),
  emailFirst('a sign in email with a region menu', 'en',
    `<form><h1>Sign in</h1>${user}<select name="region"><option>North</option></select></form>`),
  emailFirst('a sign in email and an extra text field', 'en',
    `<form>${user}<input name="branch"><button>Sign in</button></form>`, ['username', null]),
  unrelated('two declared identifiers in a sign in region', 'en',
    `<div role="form"><h2>Sign in</h2>${user}${user}</div>`, [null, null]),
  emailFirst('a branch beside the username with separate code and checkout forms', 'en',
    `<form>${user}<input name="branch"><button>Sign in</button></form>
    <form>${user}<input autocomplete="one-time-code"><button>Sign in</button></form>
    <form>${user}<input autocomplete="shipping street-address"><button>Sign in</button></form>
    <form>${user}<textarea></textarea><button>Sign in</button></form>`,
    ['username', null, null, 'code', null, null, null]),
  ...['Continue', 'Next'].map(text => emailFirst(`a sole ${text} button without submission`, 'en',
    `<form>${email}<button type="button">${text}</button></form>`)),
  login('a form with named controls for DOM accessors', 'en',
    `<form><input type="hidden" name="parentNode"><input type="hidden" name="assignedSlot">
      <input type="hidden" name="closest"><input type="hidden" name="matches">${pair}</form>`,
    [null, null, null, null, 'login', 'login'], 4, 5),
  ...errorLabels.map(error => login(`password label containing ${error}`, 'en',
    `<form>${email}<label>Password<input type="password" aria-errormessage="error">${error}</label></form>`)),
  login('a page form with search before the login and a generic submit after it', 'en',
    `<form><input type="search"><button>Search</button>${pair}${next}</form>`, [null, 'login', 'login'], 1, 2),
]
