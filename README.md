<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png">
    <img src="docs/hero-light.png" alt="The Sesame logo and the words Filled when you say so. Below them the sign-in page of a library, with the button Fill with Sesame beside the email field">
  </picture>
</h1>

<p align="center">
  <b>Your passwords, on the page where you need them.</b><br>
  This is the browser side of <a href="https://github.com/usesesame/sesame-desktop">Sesame</a>, the password manager that lives on your computer.<br>
  The extension asks. You say yes. That's the whole trick.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/sesame/aodkkjabifjcbppgccgjidcmaiamddla"><b>Add to your browser</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/usesesame/sesame-desktop">Desktop app</a>
  &nbsp;·&nbsp;
  <a href="https://usesesame.app">Website</a>
</p>

## Your passwords don't live in here

The extension keeps none of them. They stay in the vault on your computer, and
one comes over only when you approve it in Sesame. It never presses the sign-in
button for you either. That click is yours.

## What it helps with

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/approve-dark.png">
        <img src="docs/approve-light.png" alt="Sesame on the computer asks whether to fill a login on linden-library.example">
      </picture>
      <br><b>Signing in</b><br>
      Choose <b>Fill login</b>. Sesame shows which website is asking, and you
      decide.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/password-dark.png">
        <img src="docs/password-light.png" alt="The extension offers to create a password on a sign-up page">
      </picture>
      <br><b>Signing up</b><br>
      Get a strong new password in the form and in your vault at the same time.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/code-dark.png">
        <img src="docs/code-light.png" alt="The extension offers to fill a one-time code">
      </picture>
      <br><b>Typing that six digit code</b><br>
      No more reaching for your phone. Sesame fills the code too.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/card-dark.png">
        <img src="docs/card-light.png" alt="The extension offers to fill a card on a payment form">
      </picture>
      <br><b>Paying and ordering</b><br>
      Cards, names and addresses fill the same way. Your wallet can stay in the
      other room.
    </td>
  </tr>
</table>

## Install

You need Sesame desktop 0.10.0 or later on Windows or Linux.

Get the extension from the
[Chrome Web Store](https://chromewebstore.google.com/detail/sesame/aodkkjabifjcbppgccgjidcmaiamddla).
It works in Chrome and Edge, and the browser keeps it up to date. Check that the
store shows version 0.7.0 or later, because passkeys need it. If it doesn't yet, take
the [0.7.0 release](https://github.com/usesesame/sesame-browser-extension/releases/tag/v0.7.0)
and [install it by hand](LOAD-UNPACKED.md). A Firefox version is an early experiment.

Use an up to date browser that was installed the normal way, because a portable one
can't reach Sesame. On Linux, take it from your system packages or from its maker.
One from Snap or Flatpak can't reach Sesame either.

## Connect it once

1. In Sesame, open **Settings**, **Browser** and choose **Pair**.
2. In the extension options, choose **Pair with desktop**.
3. Do both windows show the same code? Approve it in Sesame, then choose **Codes
   match** in the extension. If the codes differ, cancel.

Do this for each browser profile you use. If you change your vault key later,
disconnect your browsers in Sesame and pair them again. Disconnecting covers every
profile at once.

Is Sesame closed or locked when you need a login? The extension offers to open it.
Unlock within a minute, and the fill goes on from there.

## Make it yours

Prefer the keyboard? These work on supported HTTPS pages:

| To fill | Windows and Linux | Mac |
| --- | --- | --- |
| Your login | `Alt+Shift+L` | `Command+Shift+L` |
| Your name and address | `Alt+Shift+F` | `Command+Shift+I` |

The toolbar button and these shortcuts don't need access to all your websites. Two
more things wait in the extension options, and both are off until you want them:

- **Show Sesame on websites** puts a button right beside login fields. It needs
  access to all HTTPS sites, and you can pause it on any site.
- **Use Sesame for passkeys** lets you sign in without a password. Turn on the
  option above first, then reload the pages you have open. It needs extension 0.7.0
  or later. So far we have tried it in Chrome on Linux, and not on Windows.

<details>
<summary><b>Build it yourself</b></summary>

<br>

You need Node.js 24.20.

```sh
npm ci
npm run build:chrome
```

Open the extensions page in your browser, turn on Developer mode, choose **Load
unpacked** and select `dist/chrome`.

</details>

## Find your way

| You want to | Go to |
| --- | --- |
| Install or update it by hand | [Install by hand](LOAD-UNPACKED.md) |
| Know exactly how filling works | [Design](DESIGN.md) |
| Report a security problem | [Security](SECURITY.md) |
| Fix or improve something | [Contributing](CONTRIBUTING.md) |

The extension is free software under the [AGPL 3.0 or later](LICENSE).
