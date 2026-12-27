import { emailFirst, login, type FormCase } from './cases'

const decoy = '<input type="password" autocomplete="new-password" value="untouched">'
const hiding: [string, string][] = [
  ['display none', `<div style="display:none">${decoy}</div>`],
  ['no size', '<input type="password" style="width:0;height:0;padding:0;border:0">'],
  ['outside the page', `<div style="position:absolute;left:-5000px">${decoy}</div>`],
  ['clipped to a point', `<div style="clip-path:inset(50%)">${decoy}</div>`],
  ['clipped by a parent', `<div style="height:0;overflow:hidden">${decoy}</div>`],
  ['transparent parent', `<div style="opacity:0">${decoy}</div>`],
  ['transparent field', '<input type="password" style="opacity:0">'],
  ['closed panel', `<details><summary>More</summary>${decoy}</details>`],
  ['inherited visibility hidden', `<div style="visibility:hidden">${decoy}</div>`],
  ['hidden attribute', `<div hidden>${decoy}</div>`],
  ['aria hidden on the field', '<input type="password" aria-hidden="true" autocomplete="new-password">'],
]

const credentials = '<form><input type="email"><input type="password"><button>Log in</button></form>'

export const visibility: FormCase[] = [
  login('a visible body under a hidden root', 'en',
    `<style>html{visibility:hidden}body{visibility:visible}</style>${credentials}`),
  login('page CSS displays a hidden container', 'en', `<div hidden style="display:block">${credentials}</div>`),
  login('page CSS displays a hidden field', 'en',
    '<form><input type="email"><input hidden style="display:inline-block" type="password"></form>'),
  ...[0, 1].map(focus => ({
    ...login(`open dialog with aria-hidden and focus on field ${focus}`, 'en',
      `<div role="dialog" aria-hidden="true">${credentials}</div>`), focus,
  })),
  { ...login('aria-hidden dialog with focus inside an open shadow root', 'en',
    `<div aria-hidden="true"><login-panel><template shadowrootmode="open">${credentials}</template></login-panel></div>`),
    focus: 0 },
  emailFirst('email step with an unfocused aria hidden ancestor around a password', 'en',
    `<form id="login"><input type="email"><div aria-hidden="true">${decoy}</div><button>Next</button></form>`,
    ['username', 'registration']),
  ...hiding.map(([name, hidden]) => emailFirst(`email step with a password behind ${name}`, 'en',
    `<form id="login"><input type="email">${hidden}<button>Next</button></form>`, ['username', null])),
  login('a hidden username closer to the password', 'en', `
    <form><input type="email"><div style="opacity:0"><input autocomplete="username"></div>
      <input type="password" autocomplete="current-password"></form>`, ['login', null, 'login'], 0, 2),
  login('a separate sign in in a frame', 'en', `
    <iframe srcdoc='<form><input autocomplete="username"><input type="password"></form>'></iframe>
    <form><input type="email"><input type="password"></form>`),
]
