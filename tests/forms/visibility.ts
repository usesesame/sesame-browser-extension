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
  ['aria hidden ancestor', `<div aria-hidden="true">${decoy}</div>`],
  ['opaque cover', `<div style="position:relative">${decoy}<div style="position:absolute;inset:0;background:white"></div></div>`],
]

export const visibility: FormCase[] = [
  ...hiding.map(([name, hidden]) => emailFirst(`email step with a password behind ${name}`, 'en',
    `<form id="login"><input type="email">${hidden}<button>Next</button></form>`, ['username', null])),
  login('a hidden username closer to the password', 'en', `
    <form><input type="email"><div style="opacity:0"><input autocomplete="username"></div>
      <input type="password" autocomplete="current-password"></form>`, ['login', null, 'login'], 0, 2),
  login('a separate sign in in a frame', 'en', `
    <iframe srcdoc='<form><input autocomplete="username"><input type="password"></form>'></iframe>
    <form><input type="email"><input type="password"></form>`),
]
