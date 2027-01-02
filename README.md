# Sesame browser extension

This extension fills logins, cards, addresses and one-time codes on websites. It
gets them from the
[Sesame desktop app](https://github.com/usesesame/sesame-desktop), and you
approve each fill there. The extension never stores your vault and never submits
a form for you.

Nobody independent has reviewed it yet.

## Install

You need Sesame desktop 0.10.0 or later, and Chrome or Edge on Windows or Linux.

Install it from the
[Chrome Web Store](https://chromewebstore.google.com/detail/sesame/aodkkjabifjcbppgccgjidcmaiamddla).
It works in Edge too, and the browser keeps it up to date.

On Linux, a browser from Snap or Flatpak can't reach Sesame. Use one from your
system packages or from its maker.

You can also [install it by hand](LOAD-UNPACKED.md). The Firefox version is an
experiment and not supported yet.

## Connect it to Sesame

1. Unlock Sesame on your computer.
2. In Sesame, open Settings, then Browser, and choose **Pair**.
3. In the extension options, choose **Pair with desktop**.
4. Check that both windows show the same code. Approve in Sesame, then choose
   **Codes match** in the extension. If the codes differ, cancel.

Do this once for each browser profile. If you change your vault key later,
disconnect every browser in Sesame and pair again.

## Use it

Open a sign-in page, click the Sesame button in the toolbar and choose
**Fill login**. Then approve it in Sesame.

| To fill | Windows and Linux | Mac |
| --- | --- | --- |
| Your login | `Alt+Shift+L` | `Command+Shift+L` |
| Your name and address | `Alt+Shift+F` | `Command+Shift+I` |

Two more things are off until you turn them on in the extension options:

- **Show Sesame on websites** puts a fill button beside login fields. It needs
  access to all HTTPS sites, and you can pause it for any site.
- **Use Sesame for passkeys** creates and uses passkeys. It needs the option
  above. Reload pages that were already open. We have tried it in Chrome on
  Linux, but not on Windows or in Firefox yet.

## Build it

You need Node.js 24.20.

```sh
npm ci
npm run build:chrome
```

Then open the extensions page in your browser, turn on Developer mode, choose
**Load unpacked** and select `dist/chrome`.

## Read more

- [Install by hand](LOAD-UNPACKED.md): use a downloaded or a local build.
- [Design](DESIGN.md): how filling works and how the extension talks to Sesame.
- [Security](SECURITY.md): how to report a problem.
- [Contributing](CONTRIBUTING.md): how to test, change and release it.

## Licence

The extension is free software under the [AGPL 3.0 or later](LICENSE).
