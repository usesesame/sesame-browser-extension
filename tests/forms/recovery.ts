import { login, signup, unrelated, type FormCase } from './cases'

export const recovery: FormCase[] = [
  unrelated('newsletter confirmation in a closed dialog', 'en', `
    <h1>Newsletters</h1><button type="button" aria-live="polite">Sign up</button>
    <form aria-label="sign-up confirmation form" aria-live="polite" style="display:none">
      <label for=":R9:">Enter your email</label><div><span>
        <input required type="text" id=":R9:" aria-required="true" aria-invalid="false"></span></div>
      <fieldset><input id="P0-2" type="checkbox" aria-invalid="false" name="marketing-preferences"></fieldset>
    </form>`, [null, null]),
  unrelated('a hidden newsletter cart with email autocomplete', 'fr', `
    <h1 class="newsletter__heading">Les newsletters</h1><button type="button">S’inscrire</button>
    <div class="newsletter-cart__form-input-wrap" style="display:none"><div class="form__input">
      <input type="text" id="nl-register-email" name="nl_register_email" autocomplete="email" class="form__input-field" aria-required="true">
    </div></div>`),
  unrelated('newsletter selections below a disabled signup button', 'en', `
    <h1>Newsletters</h1><div class="newsletter__signup-form is-disabled"><div class="newsletter__signup-form-inner">
      <label for="nl-email">Please enter your email:</label><input id="nl-email" type="email">
      <button disabled class="newsletter__signup-button" id="newsletters-submit" type="submit">Sign Up</button></div></div>
    <div class="newsletter__news-item-selection"><input name="newsletters[]" type="checkbox"></div>
    <div class="newsletter__news-item-selection"><input name="newsletters[]" type="checkbox"></div>`, ['identity', null, null]),
  unrelated('username or email to request a new password', 'en', `
    <form name="lostpasswordform" id="lostpasswordform" method="post">
      <p><label for="user_login">Username or Email<input type="text" name="user_login" id="user_login"></label></p>
      <p class="submit"><input type="submit" name="wp-submit" id="wp-submit" class="button-primary" value="Get new password"></p>
    </form>`, [null, null]),
  unrelated('recovery by plain text email with a hidden new password', 'en', `
    <form id="signup-modal-signup-form" method="POST" style="opacity:0">
      <input id="signup-modal-email" name="email" autocomplete="off">
      <input id="signup-modal-password" autocomplete="new-password" name="password" type="password"></form>
    <form id="account-recovery" action="/users/account-recovery" method="post">
      <div class="js-auth-item"><label for="email">Email</label>
        <div class="d-flex ps-relative"><input class="flex--item s-input" type="text" name="email" id="email"></div></div>
      <button id="submit-button" name="submit-button">Send recovery email</button></form>`, [null, null, null]),
  unrelated('account lookup by mobile number or email', 'en', `
    <form method="POST"><h1>Find your account</h1>
      <div><input aria-invalid="false" id="_r_3_" type="text"><label for="_r_3_">Mobile number or email</label></div>
    </form><div role="button">Continue</div>`),
  unrelated('password reset with a generic submit label', 'en', `
    <form class="password-reset-form password-reset-form--dwg-refresh">
      <label class="persistent-label">Email</label>
      <div><input type="email" name="email" autocomplete="off" aria-invalid="false" inputmode="text"></div>
      <button type="submit">Submit</button></form>`, ['identity']),
  unrelated('reset password inside a new user form', 'en', `
    <form id="new_user" aria-live="assertive" action="/users/password" method="post">
      <div><label for="user_email">Email</label><input required autocomplete="off" type="email" name="user[email]" id="user_email"></div>
      <button type="submit" class="gl-button btn btn-block btn-md btn-confirm">Reset password</button></form>`, ['identity']),
  signup('registration with separate username and repeated email', 'en', `
    <form class="ui form" action="/user/sign_up" method="post">
      <div class="required field"><label for="user_name">Username</label><input required id="user_name" type="text" name="user_name"></div>
      <div class="required field"><label for="email">Email address</label><input required id="email" name="email" type="email"></div>
      <div class="required field"><label for="confirm_email">Confirm email address</label>
        <input required id="confirm_email" name="confirm_email" type="email"></div>
      <div class="required field"><label for="password">Password</label>
        <input required id="password" name="password" type="password" autocomplete="new-password"></div>
      <div class="required field"><label for="retype">Confirm password</label>
        <input required id="retype" name="retype" type="password" autocomplete="new-password"></div>
      <div class="required field"><input required id="captcha" name="img-captcha-response" autocomplete="off"
        aria-labelledby="captcha-intro captcha-aid captcha-morehelp"></div>
      <button class="ui primary button tw-w-full">Register account</button></form>`,
    ['registration', 'registration', 'registration', 'registration', 'registration', null], 1, [3, 4], 2),
  unrelated('create account before choosing a password', 'en', `
    <form name="registerform" id="registerform" action="/register" method="post">
      <p class="login-username"><label for="user_login">Username</label>
        <input required type="text" name="user_login" id="user_login" class="input"></p>
      <p class="login-email"><label for="user_email">Email</label>
        <input required type="email" name="user_email" id="user_email" class="input"></p>
      <p class="login-pineapple checkbox"><label><input name="pineapple" type="checkbox" id="pineapple">Pineapple</label></p>
      <p class="login-tos checkbox"><label><input required name="terms_of_service" type="checkbox" id="terms_of_service">Accept terms</label></p>
      <p class="login-mailinglist checkbox"><label><input name="user_mailinglist" type="checkbox" id="user_mailinglist">Mailing list</label></p>
      <p class="login-submit"><input type="submit" name="wp-submit" id="wp-submit" value="Create Account"></p></form>`,
    [null, 'identity', null, null, null, null]),
  signup('optional email follows two new passwords', 'fr', `
    <h1 id="firstHeading">Créer un compte</h1><form class="mw-htmlform mw-htmlform-codex" method="post" id="userlogin2" name="userlogin2">
      <label for="wpName2">Nom d’utilisateur</label><button id="mw-username-help" type="button" aria-label="règles sur les noms d'utilisateur"></button>
      <div class="cdx-text-input"><input required id="wpName2" name="wpName" placeholder="Saisissez votre nom d’utilisateur"
        class="mw-createacct-username cdx-text-input__input" autocomplete="username"></div>
      <label for="wpPassword2">Mot de passe</label><div class="cdx-text-input cdx-text-input--has-end-icon">
        <input required id="wpPassword2" name="wpPassword" placeholder="Entrez un mot de passe" autocomplete="new-password" type="password"></div>
      <label for="wpRetype">Confirmez le mot de passe</label><div class="cdx-text-input cdx-text-input--has-end-icon">
        <input required id="wpRetype" name="retype" placeholder="Entrez à nouveau le mot de passe" autocomplete="new-password" type="password"></div>
      <label for="wpEmail">Adresse de courriel</label><div class="cdx-text-input">
        <input id="wpEmail" name="email" placeholder="Entrez votre adresse de courriel" autocomplete="email" type="email"></div>
      <button id="wpCreateaccount" type="submit" name="wpCreateaccount">Créez votre compte</button></form>`,
    ['registration', 'registration', 'registration', 'registration'], 3, [1, 2]),
  login('a localized passkey login with a transparent checkbox', 'es', `
    <h1 id="firstHeading">Ingresar</h1><form class="mw-htmlform mw-htmlform-codex webauth-credential-form" method="post" name="userlogin">
      <label for="wpName1">Usuario</label><div class="cdx-text-input">
        <input id="wpName1" name="wpName" placeholder="Escribe tu nombre de usuario" autocomplete="username webauthn"></div>
      <label for="wpPassword1">Contraseña</label><div class="cdx-text-input">
        <input id="wpPassword1" name="wpPassword" placeholder="Escribe tu contraseña" autocomplete="current-password" type="password"></div>
      <div class="cdx-checkbox"><input id="wpRemember" type="checkbox" name="wpRemember" style="opacity:0">
        <label for="wpRemember">Mantener mi sesión iniciada</label></div>
      <button id="wpLoginAttempt" type="submit" name="wploginattempt">Acceder</button></form>`, ['login', 'login', null]),
  login('short id and pw names with an accessible phone label', 'en', `
    <form class="form" id="frmNIDLogin" name="frmNIDLogin" autocomplete="off" method="POST">
      <div class="form_data focus has_label"><div class="input_wrap"><label for="id" class="input_label">ID or phone number</label>
        <input id="id" name="id" type="text" aria-label="ID or phone number" class="input_text"></div></div>
      <div class="form_data"><div class="input_wrap"><label for="pw" class="input_label">Password</label>
        <input id="pw" name="pw" type="password" aria-label="Password" class="input_text"></div></div>
      <div class="option_item stay"><input id="loginStay" type="checkbox" name="nvlong" class="input_stay" role="checkbox" aria-checked="false">
        <label for="loginStay" class="login_stay">Stay Signed in</label></div></form>`, ['login', 'login', null]),
]
