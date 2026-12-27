import { emailFirst, login, passwordStep, unrelated, type FormCase } from './cases'

export const services: FormCase[] = [
  login('a form role and password autocomplete off', 'en', `
    <form action="/login" method="post" role="form">
      <div class="form-group"><label for="email">Email address</label>
        <input required class="form-control" id="email" name="email" placeholder="Email address" type="email"></div>
      <div class="form-group"><label for="password">Password</label>
        <input required autocomplete="off" class="form-control password" id="password" name="password" placeholder="Password" type="password"></div>
      <button class="btn btn-primary btn-lg btn-block" name="commit" type="submit">Log In</button></form>`),
  login('a newsletter and a collapsed header in one sign in form', 'en', `
    <form name="aspnetForm" method="post" id="aspnetForm">
      <button>Sign in</button><div class="gb-login-form" style="display:none"><fieldset>
        <input type="text" name="LoginUserName" placeholder="Username" class="gb-form-control gb-mb-2">
        <div class="gb-form-field"><input id="gb-signin-password-input" type="password" name="LoginPassword" placeholder="Password"></div>
      </fieldset></div>
      <fieldset class="loginForm"><div class="gb-mb-2"><label for="LoginUserName">Username</label>
        <input type="text" name="LoginUserName" autocomplete="on" placeholder="Username" class="gb-form-control nc_username"></div>
        <div class="gb-form-field"><label for="LoginPassword">Password</label>
          <input type="password" name="LoginPassword" placeholder="Password" autocomplete="on" class="nc_password handlereturn gb-form-control"></div>
        <input disabled type="submit" class="gb-btn nc_login_submit" value="Sign in"></fieldset>
      <fieldset class="gb-input-group"><input type="email" name="email" class="gb-input-group__item gb-form-control"
        aria-labelledby="join-newsletter"><button type="button">Join</button></fieldset>
    </form>`, [null, null, 'login', 'login', null, 'identity'], 2, 3),
  emailFirst('a transparent password and remember choice with an external passkey button', 'en', `
    <h1>Log in to continue</h1><form id="form-login" class="css-r44k6v">
      <div class="css-3p0rff"><label id="username-label" for="username">Email*</label>
        <input required aria-labelledby="username-label" id="username" autocomplete="username" type="email" name="username" placeholder="Enter your email"></div>
      <div class="css-3p0rff" style="opacity:0"><label id="password-label" for="password">Password</label>
        <input aria-labelledby="password-label" id="password" autocomplete="current-password" type="password" name="password" placeholder="Enter password"></div>
      <label>Remember me<input type="checkbox" name="remember" style="opacity:0"></label>
      <button id="login-submit" type="submit">Continue</button></form><button id="passkey-auth-button" type="button">Passkey</button>`,
    ['username', null, null]),
  login('a hidden registration dialog above search and sign in', 'en', `
    <div style="opacity:0"><form id="signup-modal-signup-form" method="POST">
      <label for="signup-modal-email">Email</label><input id="signup-modal-email" name="email" autocomplete="off">
      <label for="signup-modal-password">Password</label>
      <input id="signup-modal-password" autocomplete="new-password" name="password" type="password"></form></div>
    <form id="search" role="search" action="/search" autocomplete="off">
      <input name="q" type="text" role="combobox" aria-haspopup="dialog" aria-expanded="false" placeholder="Search…" aria-label="Search">
    </form><form id="login-form" class="d-flex fd-column gs12 gsy" action="/users/login" method="POST">
      <div class="js-auth-item"><label class="s-label" for="email">Email</label><input class="s-input" id="email" type="email" name="email"></div>
      <div class="js-auth-item"><div class="js-password"><input class="s-input" type="password" name="password" id="password"
        autocomplete="current-password"></div><label class="s-label" for="password">Password</label></div></form>`,
    [null, null, null, 'login', 'login'], 3, 4),
  login('show password checkbox between username and password', 'en', `
    <form class="search-form search-form--primary" action="/search/" role="search">
      <input id="search" class="search-form__search" type="text" name="q" placeholder="Search projects" autocomplete="off">
      <button type="submit">Search</button></form>
    <h1 class="page-title">Log in</h1><form method="post" action="/account/login/" id="login-form">
      <div class="form-group"><label for="username">Username</label>
        <input required aria-describedby="username-errors" autocomplete="username" class="form-group__field" id="username"
          name="username" placeholder="Your username" type="text"></div>
      <div class="form-group"><label for="password">Password</label>
        <div class="split-layout"><label for="show-password"><input id="show-password" type="checkbox">Show password</label></div>
        <input required aria-describedby="password-errors" autocomplete="current-password" class="form-group__field"
          id="password" name="password" placeholder="Your password" type="password"></div>
      <input type="submit" class="button button--primary" value="Log in"></form>`, [null, 'login', null, 'login', null], 1, 3),
  login('an external provider above an email with username autocomplete', 'en', `
    <form id="auth-view-page"><h1>Sign in</h1><button type="button">Continue with a provider</button>
      <div><label for="email">Email</label><input id="email" aria-invalid="false" name="email" autocomplete="username" type="email"></div>
      <div><label for="current-password">Password</label>
        <input id="current-password" aria-invalid="false" name="password" autocomplete="current-password" type="password"></div>
      <button type="submit">Log in</button></form>`),
  emailFirst('continue and remember controls outside the form', 'en', `
    <h1 aria-label="Log In with Email">Log In with Email</h1>
    <login-identifier><template shadowrootmode="open"><form class="slds-form-element">
      <div><label class="slds-form-element__label" for="identifier-11">Email</label>
        <input class="slds-input" type="email" id="identifier-11" name="identifier" aria-describedby="error-message-unique-id-11"
          aria-invalid="false" autocomplete="username" placeholder="Enter your email address...">
        <input autocomplete="current-password" class="slds-hide" name="password" type="password" aria-hidden="true" style="display:none"></div>
    </form></template></login-identifier>
    <remember-choice><template shadowrootmode="open"><div class="slds-checkbox"><input type="checkbox" name="rememberMe" id="rememberMe-12">
      <label for="rememberMe-12">Remember Me</label></div></template></remember-choice>
    <submit-action><template shadowrootmode="open"><button type="button">Continue</button></template></submit-action>`, ['username', null, null]),
  { ...unrelated('company subdomain before single sign on', 'en', `
    <div class="account-chooser"><div class="subdomain-container">
      <input placeholder="Company name" name="subdomain" id="subdomain" class="subdomain subdomain-e2e" autocomplete="off"></div>
      <div class="o-form-button-bar"><input disabled id="btn-account-sign-in" class="button button-primary" type="submit" value="Continue"></div>
      <div style="display:none"><input id="btn-create-account" type="submit" value="Create an account"></div>
    </div>`, [null, null, null]), path: '/login/' },
  login('two formless layouts with the first hidden', 'en', `
    <div style="display:none"><h1>Sign in</h1><div><input type="email" autocomplete="username"></div>
      <div><input type="password" autocomplete="current-password"></div><input type="checkbox" aria-label="Keep me signed in"></div>
    <div><h1>Sign in</h1><button type="button">Sign in with another provider</button>
      <div><label for="_R_1_">Email or phone</label><input type="email" id="_R_1_" aria-describedby="_R_1_-info" autocomplete="username webauthn"></div>
      <div><label for="_R_2_">Password</label><input type="password" id="_R_2_" autocomplete="current-password">
        <button type="button" aria-label="Show password"></button></div>
      <input type="checkbox" aria-label="Keep me signed in" style="opacity:0"><button type="button">Sign in</button></div>`,
    [null, null, null, 'login', 'login', null], 3, 4),
  login('linked trailing labels with a hidden submit', 'en', `
    <form id="login_form" method="POST">
      <div><input autocomplete="username webauthn" aria-invalid="false" id="_r_3_" type="text" name="email">
        <label for="_r_3_">Email or mobile number</label></div>
      <div><input autocomplete="current-password" aria-invalid="false" id="_r_6_" type="password" name="pass">
        <label for="_r_6_">Password</label></div>
      <div aria-label="Log In" role="button">Log in</div><input type="submit" style="display:none"></form>`, ['login', 'login', null]),
  login('unlinked trailing labels with a disabled button role', 'en', `
    <form id="login_form" method="POST">
      <div><input autocomplete="username webauthn" aria-invalid="false" type="text" name="email"><label>Mobile number, username or email</label></div>
      <div><input autocomplete="current-password" aria-invalid="false" type="password" name="pass"><label>Password</label></div>
      <div aria-disabled="true" aria-label="Log In" role="button">Log in</div><input type="submit" style="display:none">
      <div role="button">Log in with a provider</div></form>`, ['login', 'login', null]),
  passwordStep('disabled email beside an enabled password', 'en', `
    <form aria-label="login form"><label for="email" id="label-email">Email</label>
      <div class="inputParent_1k disabled_1k"><input disabled aria-invalid="false" autocomplete="email" id="email" placeholder="Email" type="email"></div>
      <label for="password" id="label-password">Password</label>
      <div class="inputParent_1k enabled_1k"><input aria-invalid="false" autocomplete="current-password" id="password" placeholder="Password" type="password"></div>
      <button aria-disabled="true" type="submit">Log in</button></form>`, [null, 'login'], 1),
  { ...emailFirst('shared sign up and login below a search form', 'en', `
    <form action="/search" method="GET" role="search"><input aria-label="Search" autocomplete="off" name="q" placeholder="Search" type="text"></form>
    <h1>Sign up or log in:</h1><form><div><label for=":field:">Email</label>
      <input required aria-required="true" id=":field:" type="email" aria-label="Email" autocomplete="username" name="email" placeholder="Email">
    </div></form>`, [null, 'username'], 1), path: '/login' },
  login('numeric field suffixes and no name attributes', 'en', `
    <button>Sign up</button><form class="_2zDup" method="POST"><h1 class="_3U467">Log in</h1>
      <div class="_1Um2j"><input autocomplete="email" placeholder="Email or username" class="_298F2" id="web-ui1" type="text"></div>
      <div class="_1Um2j"><input autocomplete="current-password" placeholder="Password" class="_298F2" id="web-ui2" type="password"></div>
      <button type="submit">LOG IN</button><button type="button">Sign in with another provider</button></form>`),
]
