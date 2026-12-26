import { login, type FormCase } from './cases'

export const publicForms: FormCase[] = [
  login('a passkey alternative with a remembered username', 'de', `
    <h1 id="firstHeading">Anmelden</h1>
    <form class="mw-htmlform mw-htmlform-codex webauth-credential-form" method="post" name="userlogin">
      <label class="cdx-label__label" for="wpName1">Benutzername</label>
      <div class="cdx-field__control"><div class="cdx-text-input">
        <input id="wpName1" name="wpName" placeholder="Gib deinen Benutzernamen ein"
          class="loginText mw-userlogin-username cdx-text-input__input" autocomplete="username webauthn">
      </div></div>
      <label class="cdx-label__label" for="wpPassword1">Passwort</label>
      <div class="cdx-field__control"><div class="cdx-text-input">
        <input id="wpPassword1" name="wpPassword" placeholder="Gib dein Passwort ein"
          class="loginPassword mw-userlogin-password cdx-text-input__input" autocomplete="current-password" type="password">
      </div></div>
      <div class="cdx-checkbox"><input type="checkbox" id="wpRemember" name="wpRemember" style="opacity:0">
        <label for="wpRemember">Angemeldet bleiben</label></div>
      <button id="wpLoginAttempt" type="submit" name="wploginattempt">Anmelden</button>
    </form>`, ['login', 'login', null]),
  login('a hidden and a visible remember choice with the same name', 'en', `
    <form id="login_form" action="/login" method="post">
      <input type="hidden" name="referer" id="referer" autocomplete="off">
      <div class="mb-3"><label class="form-label" for="username">Email Address or Username</label>
        <input name="username" id="username" class="form-control" type="text"></div>
      <div class="mb-3"><label class="form-label" for="password">Password</label>
        <input autocomplete="on" name="password" id="password" class="form-control" type="password"></div>
      <div class="form-check mb-3"><input type="hidden" name="remember_me" autocomplete="off">
        <input class="form-check-input" type="checkbox" name="remember_me" id="remember_me">
        <label class="form-check-label" for="remember_me">Remember me</label></div>
      <input type="submit" name="commit" class="btn btn-primary" value="Log in">
    </form>`, [null, 'login', 'login', null, null, null], 1, 2),
]
