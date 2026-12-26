import { emailFirst, login, passwordStep, unrelated, type FormCase } from './cases'

export const other: FormCase[] = [
  unrelated('comment with an email address', 'en', `
    <form id="comment"><textarea name="comment">A review</textarea>
      <input type="email"><button>Post comment</button></form>`, ['identity']),
  unrelated('guest checkout with a Continue button', 'en', `
    <form id="checkout"><h1>Checkout</h1><input type="email" autocomplete="email">
      <button>Continue</button></form>`, ['identity']),
  unrelated('invite a colleague', 'en', '<form><input type="email" name="invitee"><button>Invite</button></form>'),
  unrelated('delivery address with contact details', 'en', `
    <form><input type="email"><input autocomplete="shipping address-line1"><input autocomplete="shipping postal-code">
      <button>Continue</button></form>`, ['identity', 'identity', 'identity']),
  unrelated('filter by account', 'en', '<form><input name="account_filter" placeholder="Filter"><button>Filter</button></form>'),
  unrelated('password revealed by the eye button', 'en', `
    <form id="login"><input type="text" name="password" autocomplete="current-password">
      <button type="button" aria-label="Hide password" aria-pressed="true"></button><button>Sign in</button></form>`),
  unrelated('code step with an email field', 'en', `
    <form><input type="email" value="mira@harbour.example"><input inputmode="numeric" autocomplete="one-time-code">
      <button>Continue</button></form>`, ['identity', 'code']),
  unrelated('request a password reset', 'en', `
    <form id="forgot-password"><input type="email" autocomplete="email">
      <button>Send reset link</button></form>`, ['identity']),
  unrelated('email without an account action', 'en', '<form><input placeholder="Email"></form>'),
  passwordStep('read only account on a password step', 'ru', `
    <form><input name="login" readonly value="mira@harbour.example"><input type="password"><button>Войти</button></form>`,
    [null, 'login'], 1),
  { path: '/login', ...emailFirst('only the address of the page identifies sign in', 'en', '<form><input type="email"><button>Submit</button></form>') },
  login('a card field next to a separate sign in', 'en', `
    <form><input autocomplete="cc-number"></form><form><input autocomplete="username"><input type="password"></form>`,
    ['card', 'login', 'login'], 1, 2),
]
