import { formIntent } from './form-intent'
import { accountIntent } from './account-intent'
import { accounts } from './accounts'
import { adjacent } from './adjacent'
import { emailFirst, login, passwordStep, signup, unrelated, type FormCase } from './cases'
import { other } from './other'
import { publicForms } from './public'
import { recovery } from './recovery'
import { services } from './services'
import { signInVariants } from './sign-in'
import { visibility } from './visibility'

const signIn = '<form><input autocomplete="username"><input type="password" autocomplete="current-password"><button>Sign in</button></form>'
const signUp = '<form><input type="email"><input type="password" autocomplete="new-password"><button>Create account</button></form>'
const twoLogins = `<header>${signIn}</header><main>${signIn}</main>`
const mixed = signIn + signUp

export const forms: FormCase[] = [
  ...formIntent,
  emailFirst('email first with a hidden password', 'en', `
    <form class="sign-in-form"><h1>Welcome Back</h1>
      <input class="bz-input email-field" name="email-field" id="email-field" type="text" placeholder="Email" value="">
      <input class="bz-input hidden-password-field" name="" type="password" placeholder="" value="" style="display: none">
    </form>`, ['username', null]),
  login('secondary actions inside sign in', 'en', `
    <form><label>Email<input type="email"></label><label>Password<input type="password"></label>
      <button type="button">Forgot password?</button><button type="submit">Sign in</button>
      <button type="button">Create account</button></form>`),
  passwordStep('password followed only by Next', 'en', '<form><input type="password"><button>Next</button></form>'),
  passwordStep('email shown as fixed text', 'es', '<form><p>mira@harbour.example</p><input type="password"><button>Continuar</button></form>'),
  passwordStep('confirm it is you', 'en', `<form><h2>Confirm it's you</h2><input type="password"><button>Confirm</button></form>`),
  login('username known only by a label', 'en', '<form><label>Username<input></label><input type="password"></form>'),
  login('username known only by its placeholder', 'lt', '<form><input placeholder="Naudotojo vardas"><input type="password"><button>Prisijungti</button></form>'),
  login('username known only by an accessible name', 'ja', '<form><input aria-label="ユーザー名"><input type="password"><button>ログイン</button></form>'),
  login('open shadow root', 'en', `<account-box><template shadowrootmode="open">${signIn}</template></account-box>`),
  login('two fields in a section without a form', 'fr', `
    <section><h2>Connexion</h2><div><input type="email"></div><div><input type="password"></div>
      <button>Se connecter</button></section>`),
  login('sign in beside sign up without focus', 'en', mixed, ['login', 'login', 'registration', 'registration']),
  { ...signup('sign up beside sign in with focus', 'en', mixed, ['login', 'login', 'registration', 'registration'], 2, [3]), focus: 2 },
  {
    name: 'two sign ins without focus', lang: 'en', html: twoLogins,
    offers: 'ambiguous', prompt: ['login', 'login', 'login', 'login'],
    writes: { login: 'multiple-matches' },
  },
  { ...login('focus in the second sign in', 'en', twoLogins, ['login', 'login', 'login', 'login'], 2, 3), focus: 3 },
  signup('create and repeat a password', 'de', `
    <form><input type="email"><input type="password" autocomplete="new-password">
      <input type="password" autocomplete="new-password"><button>Registrieren</button></form>`,
    ['registration', 'registration', 'registration'], 0, [1, 2]),
  {
    name: 'change and repeat a password', lang: 'de',
    html: `<form><input type="password" autocomplete="current-password"><input type="password" autocomplete="new-password">
      <input type="password" autocomplete="new-password"><button>Passwort ändern</button></form>`,
    offers: 'password-change', prompt: [null, null, null],
    writes: { login: 'signup-or-password-change', stored: 0, generated: [1, 2] },
  },
  unrelated('search the user directory', 'en', '<form role="search"><input type="search" name="username"><button>Search</button></form>'),
  unrelated('newsletter subscription', 'fr', '<form><h2>Newsletter</h2><input type="email"><button>Je m’inscris</button></form>', ['identity']),
  unrelated('coupon code', 'en', '<form><input name="coupon" value="GARDEN"><button>Apply</button></form>'),
  unrelated('contact the shop', 'en', '<form><input type="email"><textarea>My order</textarea><button>Contact us</button></form>', ['identity']),
  ...other,
  ...visibility,
  ...publicForms,
  ...accounts,
  ...services,
  ...recovery,
  ...adjacent,
  ...signInVariants,
  ...accountIntent,
]
