import { login, unrelated, type FormCase } from './cases'

export const adjacent: FormCase[] = [
  unrelated('search input without a form', 'de', `
    <div><input id="searchInput" aria-label="Intelligente Suche ..." type="search" autocomplete="off" placeholder="Intelligente Suche ..."></div>`),
  unrelated('site search beside a hidden directory search', 'fr', `
    <form id="header-search-main" method="get" role="search" class="fr-search-bar sp-autocomplete select-a11y" aria-label="Tout le site">
      <label class="fr-label" for="header-search-input">Recherche</label>
      <input class="fr-input" type="search" id="header-search-input" name="keyword" autocomplete="off"
        placeholder="Rechercher sur le site" aria-describedby="messageheader-search-input">
      <button class="fr-btn" type="submit">Rechercher sur le site</button></form>
    <form id="search-form-fs" method="get" style="visibility:hidden">
      <input required class="fr-input" type="search" id="search-input-fs" name="search" autocomplete="off"></form>`, [null, null]),
  unrelated('search by service name using a text combobox', 'tr', `
    <form id="searchForm" name="searchForm" method="get" action="/arama">
      <label for="searchField">Aranan Terim</label>
      <input id="searchField" name="aranan" type="text" placeholder="Size nasıl yardım edebilirim?" autocomplete="off"
        role="combobox" aria-controls="popSearch" aria-autocomplete="list" aria-expanded="false">
      <input id="searchButton" type="submit" value="Ara"></form>`, [null, null]),
  unrelated('content finder with a visually hidden label', 'en', `
    <form class="mod-finder js-finder-searchform form-search" method="get" aria-label="Search">
      <label for="mod-finder-searchword315" class="visually-hidden finder" style="position:absolute;clip-path:inset(50%)">Search</label>
      <div class="awesomplete"><input type="text" name="q" id="mod-finder-searchword315" class="js-finder-search-query form-control"
        placeholder="Search …" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-owns="awesomplete_list_1" role="combobox"></div>
    </form>`),
  unrelated('domain lookup with spaces in the input name', 'en', `
    <div><input name="type-the domain you want" type="text" placeholder="Type the domain you want"
      aria-invalid="false" autocomplete="off" aria-required="false"></div><button type="button" aria-label="Search">Search</button>`),
  unrelated('course catalog and a separate Next button', 'en', `
    <form class="search-form" role="search"><div class="cds-Search-base">
      <input autocomplete="off" id="search-autocomplete-input" name="query" placeholder="What do you want to learn?"
        type="text" aria-label="Search catalog" aria-autocomplete="list" role="combobox" aria-expanded="false"></div>
      <button type="submit" aria-label="Search"></button></form><button type="button">Next</button>`),
  unrelated('site search with a language picker', 'en', `
    <form class="pure-form" id="search-form"><fieldset><div class="search-input">
      <input id="searchInput" name="search" type="search" autocomplete="off">
      <label for="searchLanguage" id="jsLangLabel" class="js-langpicker-label">en</label>
      <select id="searchLanguage"><option>en</option></select></div>
      <button class="pure-button pure-button-primary-progressive" type="submit">Search</button></fieldset></form>`),
  unrelated('an offscreen menu search on the newsletters page', 'it', `
    <form class="menu--burger__search" method="post" style="position:absolute;left:-5000px">
      <div class="burger-input-container"><input type="text" name="search" class="search-input js-search-input" placeholder="Cerca"></div>
    </form>`),
  { ...unrelated('phone and SMS code in matching telephone fields', 'zh', `
    <form class="SignFlow Login-content"><div class="SignFlow-tab SignFlow-tab--active" role="button">验证码登录</div>
      <div class="SignFlow-tab" role="button">密码登录</div>
      <div class="SignFlowInput SignFlow-accountInputContainer"><label class="SignFlow-accountInput Input-wrapper">
        <input name="username" type="tel" class="Input username-input" placeholder="手机号"></label></div>
      <div class="SignFlowInput SignFlow-smsInput"><label class="Input-wrapper">
        <input name="digits" type="tel" class="Input username-input" placeholder="输入 6 位短信验证码"></label></div>
      <button type="button">获取短信验证码</button><button type="button">忘记密码</button>
      <button type="submit">登录/注册</button></form>`, ['identity', 'code']), path: '/signin' },
  unrelated('text search with a hidden suggestion field', 'pt', `
    <div role="button" class="searchHeader__search">Pesquisar
      <input type="text" placeholder="BUSCAR" aria-label="text" class="searchHeader__input"></div>
    <form style="display:none"><div class="suggest__search"><input type="text" aria-label="BUSCAR" placeholder="BUSCAR" class="suggest__input"></div>
      <div role="button" aria-label="Fechar pesquisa"></div></form>`, [null, null]),
  unrelated('service search with voice entry', 'pt', `
    <form class="aa-Form" role="search"><div class="aa-InputWrapper">
      <input class="aa-Input" aria-autocomplete="both" aria-labelledby="searchtext-label" id="searchtext-input" autocomplete="off"
        placeholder="O que você procura?" type="search"></div>
      <button type="button" class="btn-busca-por-voz" aria-label="Pesquisar por voz"></button></form>`),
  unrelated('job search with two category filters', 'pt', `
    <form class="emprego-search-form"><div class="emprego-search-field">
      <input class="emprego-search-input" id="ses-1-q" type="search" name="pesquisa" autocomplete="off" placeholder="Função, Palavra-chave, Empresa ou Localidade">
    </div><div class="emprego-search-combo">
      <input class="emprego-search-input" id="ses-2-in" type="text" autocomplete="off" placeholder="Categoria"
        role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ses-2-lb"></div>
    <div class="emprego-search-combo"><input class="emprego-search-input" id="ses-3-in" type="text" autocomplete="off"
      placeholder="Distrito" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ses-3-lb"></div></form>`,
    [null, null, null]),
  unrelated('a sticky search copy with the same accessible name', 'cs', `
    <form class="sticky-header-search__form" style="display:none"><label>
      <input class="szn-input-with-suggest-list sticky-header-search__input input" name="q" autocomplete="off" aria-label="Vyhledat"></label></form>
    <form class="ogm-search__form"><div class="search-form__input-wrap"><label>
      <input class="szn-input-with-suggest-list search-form__input input" name="q" autocomplete="off" aria-label="Vyhledat"></label></div></form>`,
    [null, null]),
  login('a shop login followed by a newsletter outside the form', 'en', `
    <h3>Login</h3><form method="post"><div class="form-group">
      <label for="input-email">Email</label><input type="text" name="email" placeholder="Email" id="input-email" class="form-control"></div>
      <div class="form-group"><label for="input-password">Password</label>
        <input type="password" name="password" placeholder="Password" id="input-password" class="form-control"></div>
      <button type="submit" class="btn btn-primary btn-lg hidden-xs">Login</button></form>
    <section><div class="input-group newsletter">
      <input type="text" name="newsletter" placeholder="Enter your email address" class="form-control"></div></section>`,
    ['login', 'login', null]),
]
