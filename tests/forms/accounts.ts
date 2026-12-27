import { emailFirst, login, passwordStep, unrelated, type FormCase } from './cases'

export const accounts: FormCase[] = [
  login('a required looking text field hidden below the password', 'en', `
    <form action="/session" method="post">
      <div><label for="login_field">Username or email address</label>
        <input required type="text" name="login" id="login_field" autocomplete="username" class="form-control js-login-field"></div>
      <div class="position-relative"><label for="password">Password</label>
        <input required type="password" name="password" id="password" class="form-control js-password-field" autocomplete="current-password">
        <input hidden class="form-control" type="text" name="required_field"></div>
      <input type="submit" name="commit" class="btn btn-primary btn-block js-sign-in-button" value="Sign in">
    </form><form hidden class="js-conditional-webauthn-placeholder" action="/session" method="post">
      <input hidden type="text" name="required_field"></form>
    <button type="button">Sign in with a passkey</button>`, ['login', 'login', null, null, null]),
  emailFirst('identifier with a hidden password in another section', 'en', `
    <h1>Sign in</h1><form class="dWbYgb" method="POST">
      <div class="fjpXlc"><label class="dXXNOd">Email or phone
        <input class="xyezD" type="text" name="identifier" id="identifierId" autocomplete="username"></label></div>
      <section class="aN1Vld" style="display:none"><div class="yOnVIb">
        <input type="password" name="hiddenPassword" class="hJIRO" aria-hidden="true"></div></section>
      <button name="action" id="identifierNext">Next</button></form>`, ['username', null]),
  emailFirst('username recovery and a create account control', 'en', `
    <form method="post" autocomplete="off"><h1>Sign in</h1>
      <div class="fui-Field"><label for="usernameEntry">Email or phone number</label>
        <span><input type="email" id="usernameEntry" autocomplete="username webauthn"
          aria-describedby="field-7__validationMessage" class="fui-Input__input"></span></div>
      <button type="button">Forgot your username?</button><button type="submit">Next</button>
      <span role="button">Create an account</span></form>`),
  emailFirst('a challenge with two submit buttons', 'en', `
    <h1>Sign in</h1><form id="challenge-form" method="post" class="flex-col flex gap-x-6 gap-y-6">
      <div><label for="username">Username or email</label><input id="username" aria-required="true" type="text" name="username"></div>
      <label>Stay signed in<input id="persistent" type="checkbox" name="persistent" style="opacity:0"></label>
      <button type="submit" aria-busy="false" name="signin">Next</button>
      <button type="submit" name="tpaProvider">Sign in with another service</button><a role="button">Create account</a>
    </form>`, ['username', null]),
  emailFirst('username linked to both label and description', 'en', `
    <h1 class="sign-layout-title">Sign in</h1><form name="loginForm" method="post">
      <label for="username" id="label-5">Email or username</label>
      <div class="input"><div class="flex flex-1"><input autocomplete="username" aria-invalid="false" id="username"
        aria-describedby="id-4" aria-labelledby="label-5" class="input-element w-full"></div></div>
      <label class="checkbox-container"><input id="staySignedIn" class="checkbox-input" type="checkbox" style="opacity:0"></label>
      <label for="staySignedIn">Keep me signed in</label><button aria-busy="false" type="submit">Continue</button>
      <button type="button" class="support-dropdown-button" aria-expanded="false">Trouble signing in?</button>
    </form>`, ['username', null]),
  emailFirst('floating label after a text field and a non submit button', 'fr', `
    <h2 class="login-title">Connexion</h2><form id="login-form" name="login" method="post" autocomplete="off">
      <div class="with-floating-label"><input required id="login" type="text" class="input" name="login">
        <label for="login">Adresse email</label></div>
      <button id="advance-to-password" type="button" name="advance-to-password" class="btn-base primary-button">Suivant</button>
    </form>`),
  unrelated('search suggestions and an image picker', 'ru', `
    <form role="search" aria-label="Поиск в интернете">
      <input class="arrow__input mini-suggest__input" autocomplete="off" aria-autocomplete="list"
        aria-label="Запрос" role="combobox" name="text" aria-expanded="false">
      <div class="image-search"><input type="file" id="image_search" class="image-search__picker" style="opacity:0">
        <label for="image_search" aria-label="Поиск по картинке"></label></div>
    </form>`, [null, null]),
  login('an alternative passwordless button after submit', 'en', `
    <form class="container-fluid" id="login-form" method="POST">
      <label id="userId-label" for="userId-text-input-field" aria-hidden="false">Username</label>
      <div class="logon-xs-toggle"><input required class="public-logon input logon-xs-toggle" id="userId-text-input-field"
        type="text" aria-invalid="false" autocomplete="username"></div>
      <label id="password-label" for="password-text-input-field" aria-hidden="false">Password</label>
      <div class="logon-xs-toggle"><input required class="public-logon input-password logon-xs-toggle"
        id="password-text-input-field" type="password" aria-invalid="false" autocomplete="off" name="password"></div>
      <button type="button" id="show-hide-btn">ShowPassword</button>
      <input id="rememberMe" type="checkbox" style="opacity:0"><label for="rememberMe">Remember username</label>
      <button type="submit" id="signin-button">Sign in</button>
      <button type="button" class="passwordless-btn">Passwordless sign in</button>
    </form>`, ['login', 'login', null]),
  login('sign on with autocomplete disabled and trailing labels', 'en', `
    <h2 id="sign-on-header">Good afternoon</h2><form autocomplete="off" name="signon" id="frmSignon" method="post">
      <div class="form-field"><input type="text" id="userid" class="form-element formElementText login_field signon-in"
        name="j_username" autocomplete="off"><label for="userid" id="userid_label" class="id_label">Username</label></div>
      <div class="form-field mr-tp-10 password-div"><input type="password" id="password"
        class="form-element formElementPassword login_field signon-in pmask" name="j_password" autocomplete="off">
        <label for="password" id="password_label">Password</label><a role="button" aria-label="Show password">Show</a></div>
      <div class="save-username"><input type="checkbox" id="saveusername" name="saveusername" style="width:0;height:0"></div>
      <div class="form-button"><input type="submit" name="btnSignon" id="btnSignon" value="Sign On"></div>
    </form>`, ['login', 'login', null, null]),
  login('existing user sign in in a new user form', 'en', `
    <h1 class="page-heading">Sign in for existing users</h1>
    <form class="simple_form margin-top-4 new_user" id="new_user" autocomplete="off" method="post">
      <lg-validated-field><div class="email required user_email">
        <label for="user_email">Email address</label><input required aria-invalid="false" type="email" name="user[email]" id="user_email">
      </div></lg-validated-field>
      <lg-validated-field><div><label for="password-toggle-input">Password</label>
        <input required autocomplete="current-password" id="password-toggle-input" aria-invalid="false" type="password" name="user[password]">
      </div></lg-validated-field>
      <lg-password-toggle><input id="password-toggle" type="checkbox" style="position:absolute;left:-5000px"
        aria-controls="password-toggle-input"><label for="password-toggle">Show password</label></lg-password-toggle>
      <button name="button" type="submit">Submit</button></form>`, ['login', 'login', null]),
  passwordStep('a password beside a certificate file picker', 'de', `
    <h1>Login-Optionen</h1><h2>Zertifikatsdatei</h2>
    <div class="file-upload"><div class="file-upload__wrapper">
      <label class="file-upload__label" for="loginBox.file_cert">Zertifikatsdatei</label>
      <button class="file-upload__inputSubmit">Durchsuchen</button>
      <input id="loginBox.file_cert" type="file" class="file-upload__inputFile" style="display:none"></div></div>
    <label id="label-password" for="password" class="formItem__label">Passwort</label>
    <div class="formItem__fieldGroup"><div class="formItem__fieldItem">
      <input class="formItem__field formItem__field--password" id="password" type="password" aria-required="false">
      <button role="checkbox" aria-checked="false">Passwort anzeigen</button></div></div>
    <button class="interactive interactive--primary" id="bestaetigenButton">Login</button>`, [null, 'login'], 1),
  login('two headings for returning and new users', 'en', `
    <form class="e1rk860t0" method="POST"><h1>Enter your info to sign in</h1><h2>Or get started with a new account.</h2>
      <div><label>Email or mobile number</label><input type="text" autocomplete="email" name="userLoginId"></div>
      <div><label>Password</label><input type="password" autocomplete="password" name="password"></div>
      <button type="submit">Continue</button><button type="button">Get Help</button></form>`),
  emailFirst('welcome heading outside a bare form', 'en', `
    <h1>Welcome back</h1><form><div><label for="username">Email</label>
      <input aria-invalid="false" id="username" type="text" autocomplete="username"></div>
      <button type="submit">Continue</button></form>`),
  emailFirst('disabled continue button followed by sign up', 'en', `
    <h1>Log in</h1><form name="login-submit-form"><label for="login-username">Email or Username</label>
      <div><div><input id="login-username" aria-label="Email or Username" type="text" autocomplete="username webauthn"></div></div>
      <button disabled type="submit">Continue</button><button>Continue with another service</button>
      <button>Don't have an account? Sign up</button></form>`),
  emailFirst('email after separate provider forms', 'en', `
    <form method="POST" action="/join"><button type="submit">Continue with a provider</button></form>
    <form id="unified_auth_email_form" class="css-0"><div class="chakra-form-control">
      <input autocomplete="username" id="unified_auth_email" class="chakra-input">
      <label for="unified_auth_email" class="chakra-form__label">Enter email</label></div>
      <iframe aria-hidden="true" hidden></iframe><textarea hidden></textarea>
      <button type="submit" class="chakra-button">Continue with email</button></form>`),
  emailFirst('two disabled login methods and a transparent password label', 'en', `
    <h1>Log In</h1><form class="Form_form__r4ykg" autocomplete="on" method="POST">
      <div><label>Email Address<input required class="email-input__field--H4fRW" autocomplete="email" type="email" name="email"></label></div>
      <div><label class="password-input__label--xd3LG" style="opacity:0">Password
        <input required autocomplete="current-password" aria-invalid="false" aria-label="Password" type="password" name="password">
        Show</label></div>
      <button aria-disabled="true" type="submit">Get a one-time login code</button>
      <button aria-disabled="true" type="submit">Log in with password</button></form>`, ['username', null]),
  emailFirst('shared account entry with an autofill hint', 'en', `
    <h1>Log in or sign up for free</h1><form method="POST">
      <div class="_susi-auth-field"><div class="_field-input-wrapper"><label class="_field-input-label">Email</label>
        <input type="email" name="susi_email" autocomplete="username webauthn" aria-invalid="false" inputmode="email">
        <input class="_hide-password" type="password" id="credential-autofill-hint" name="autofill-password" style="display:none">
      </div></div><button type="submit">Continue</button></form>`, ['username', null]),
  login('passkey autocomplete on both fields and two checkboxes', 'en', `
    <form name="loginform" id="loginform" method="post">
      <p class="login-username"><label for="user_login">Username or Email Address</label>
        <input type="text" name="log" id="user_login" class="input" autocomplete="username webauthn"></p>
      <p class="login-password"><label for="user_pass">Password</label><span class="wp-pwd">
        <input type="password" name="pwd" id="user_pass" class="input password-input" autocomplete="current-password webauthn">
        <button type="button" id="wp-hide-pw" aria-label="Show password"></button></span></p>
      <p class="login-pineapple login-remember checkbox"><label><input name="pineapple" type="checkbox" id="pineapple">Pineapple</label></p>
      <p class="login-remember"><label><input name="rememberme" type="checkbox" id="rememberme">Remember me</label></p>
      <p class="login-submit"><input type="submit" name="wp-submit" id="wp-submit" class="button button-primary" value="Log In"></p>
    </form>`, ['login', 'login', null, null, null]),
]
