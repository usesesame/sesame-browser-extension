# Sesame browser extension

This is the browser extension for the Sesame password manager. It fills logins,
identities, cards and one-time codes on web pages, and every fill needs your
approval in the Sesame desktop app. The extension never holds your vault and
never submits a form for you.

This build requires a desktop and browser that support pairing. Sesame
desktop 0.4.1 or later recognizes the store copy, but recognition alone
does not allow vault access. Use a matching build with protocol version 10
and a browser with Ed25519 and X25519 support in Web Crypto.

On Windows and Linux, use Chrome or Edge. On Linux, install the browser from your system
packages or from its vendor, because a Snap or Flatpak browser cannot reach
desktop apps. An experimental Firefox build comes from the
same source, but it is not a supported release yet.

## Install

Use the [0.7.0 pre-release](https://github.com/usesesame/sesame-browser-extension/releases/tag/v0.7.0)
with [Sesame desktop 0.10.0](https://github.com/usesesame/sesame-desktop/releases/tag/v0.10.0).
If the [Chrome Web Store](https://chromewebstore.google.com/detail/sesame/aodkkjabifjcbppgccgjidcmaiamddla)
lists 0.7.0, you can install it there for automatic updates.

For a manual install, download `sesame-extension-0.7.0-chromium.zip` from the
release and unzip it into a folder you can keep. Open the extensions page in
your browser, turn on Developer mode and choose Load unpacked. Select that folder.

To update a manual install, close the browser, replace the files in the same
folder and reopen the same profile. On the extensions page, choose **Reload**
next to Sesame. Do this even if the new version number already appears.

## Pair this browser

Unlock your vault. In the desktop app, open Settings, choose Browser and
then Pair browser. In extension Options, choose Pair with desktop.
Check that all three groups of characters match in both windows. Approve on
desktop and choose Codes match in the extension. Cancel if the codes differ.

Pair each profile separately. Disconnect every browser in desktop Browser
settings removes access for every paired profile. After changing your vault
key, disconnect them all and pair again.

## Using it

Open the toolbar popup on a sign-in page and choose Fill login, or press
`Alt+Shift+L` on Windows and Linux or `Command+Shift+L` on Mac. Press
`Alt+Shift+F` or `Command+Shift+I` to fill your saved identity instead.

If Sesame is closed, choose **Open Sesame and fill login**. If it is locked,
choose **Unlock and fill login**. Unlock within a minute, then check the site
in Sesame and approve the fill. You can let the popup close.

To see **Fill with Sesame** beside a login field, open extension Options and
turn on **Show Sesame on websites**. Allow access to all HTTPS sites when
the browser asks. You can pause it for a site in the toolbar popup or turn it
off in Options. The toolbar and keyboard shortcuts work without this access.

To use passkeys, turn on **Show Sesame on websites** and then **Use Sesame for
passkeys** in Options. Reload pages that were already open, and approve each
passkey in the desktop app. We have tried passkeys in Chrome on Linux, but not
on Windows or in Firefox yet.

## Development

You need Node.js 24.20 and a Chromium for the browser tests.

```sh
npm ci
npm run build:chrome
npm run verify
```

Load `dist/chrome` or `dist/edge` with Load unpacked to try your build.
[LOAD-UNPACKED.md](LOAD-UNPACKED.md) explains why the source folder itself
can't be loaded. `npm run verify` runs everything a pull request needs, including
a real Chromium, and [CONTRIBUTING.md](CONTRIBUTING.md) lists what to run for
each kind of change.

## How it talks to the desktop app

The desktop app owns the native messaging protocol, and this repository keeps a
pinned copy of each version under `contracts/browser/`. Version 1 covers
identities, saving and the basic requests, version 2 covers cards, version 3
and version 5 cover logins, version 4 covers one-time codes, version 6 adds the
capability check, version 7 lets a login match anywhere on the same site
when its rule allows that, version 8 lets the desktop create and keep new
passwords for sign-up and password changes, and version 9 reports whether a
running desktop is locked and lets a sign-up approval fill an email or username
alongside the generated password. Version 10 authenticates and encrypts
vault requests and replies. Version 11 creates and uses passkeys. Changing the wire format starts with a new
contract in the desktop repository.

The native host that the browser starts ships with the desktop app, which
registers it for each supported browser on every start.
[DESIGN.md](DESIGN.md) covers the host, the fill flow and the security limits,
and [SECURITY.md](SECURITY.md) says how to report a problem.

## Releases

A version tag runs the release workflow. It builds the Chrome, Edge and Firefox
packages, attests them and drafts a GitHub pre-release with the downloadable
Chromium zip. [CONTRIBUTING.md](CONTRIBUTING.md#releasing-to-the-stores) has
the steps.
