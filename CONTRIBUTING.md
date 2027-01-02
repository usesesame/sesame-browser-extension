# Contributing to the Sesame browser extension

This is the extension for Chrome and Edge, with an experimental package for Firefox. It runs inside pages it doesn't control, so the rules here are
stricter than in the rest of Sesame.

| I want to | Go to |
| --- | --- |
| Make my first change | [Set up](#set-up) |
| Know what to run before review | [Before review](#before-review) |
| Know what the code may never do | [Code rules](#code-rules) |
| Change the messages with the desktop | [Changing the protocol](#changing-the-protocol) |
| Try pairing and filling by hand | [Fill with the real desktop](#fill-with-the-real-desktop) |
| Put a version in the stores | [Releasing to the stores](#releasing-to-the-stores) |

> [!CAUTION]
> **Never commit or attach anything real.** That means passwords, vaults, exports, PINs, recovery kits, backup codes, authenticator secrets and account tokens.
> Tests use invented data only. A login must never reach a test log, a screenshot, an environment variable or a diagnostic.

## Is this the right repository?

| You want to change | Repository |
| --- | --- |
| The vault, unlocking, encryption, backups or import | [sesame-desktop](https://github.com/usesesame/sesame-desktop) |
| The helper that connects the browser to the desktop | [sesame-desktop](https://github.com/usesesame/sesame-desktop) |
| The messages between the two | [sesame-desktop](https://github.com/usesesame/sesame-desktop) first, then [here](#changing-the-protocol) |
| Accounts, administration or your own server | [sesame-server](https://github.com/usesesame/sesame-server) |
| The website | [sesame-website](https://github.com/usesesame/sesame-website) |

## Set up

You need Node.js 24.20 and a Chromium. You don't need the desktop app or a vault.

```bash
npm ci
npx playwright-core install chromium
npm run ci
```

Is your Chromium somewhere unusual? Set `SESAME_BROWSER_TEST_EXECUTABLE` to it. Without a browser, `npm run release:check` runs the rest. If the checks fail
before you changed anything, something is missing on your computer.

Then read these:

1. [DESIGN.md](DESIGN.md) for the permissions, how filling works and where the desktop takes over
2. [SECURITY.md](SECURITY.md) for what counts as a security problem here
3. [LOAD-UNPACKED.md](LOAD-UNPACKED.md) for loading your own build

## Before review

Run `npm run verify` before you ask for review. It does the same as the check on the pull request: `npm run ci`, and then an audit of the libraries that
end up in the builds.

| You changed | Run |
| --- | --- |
| Anything | `npm run verify` |
| `src/protocol/` or `contracts/` | `npm run verify` and `npm run compat:host` |
| `manifests/` | `npm run verify`, and load both unpacked builds |

Name the exact commands in the pull request. "Tested" is not an answer.

## Code rules

`eslint.config.js` has all of them, each with its reason. The important ones:

- **A login lives only while it is being filled.** Nothing like it goes into `chrome.storage`, a badge, a diagnostic, the console or an error.
  `chrome.storage.local` holds only the settings for the button in the page. `chrome.storage.session` holds only handles for changes that wait, and those
  reveal no secret. Storage of the page itself is off limits too.
- **Build elements one by one in a page.** Never parse markup or build code while running.
- **A fill belongs to one document, one tab, one window and one website.** Check all four again before you write.
- **The person submits the form.** The extension never submits it, and never clicks through a sign-in step.

## Changing the protocol

The desktop owns the protocol, because it owns the helper. This repository keeps exact copies, from `contracts/browser/v1/` to `contracts/browser/v11/`.
Changing only the TypeScript types here is a bug.

1. Change it in the desktop repository first, with a new tagged folder such as `contracts/browser/v2/`.
2. Copy that folder here, byte for byte. Write its source commit and SHA-256 digests in `SOURCE.json`.
3. Choose which versions still work together. People update the store extension and the desktop at different times, so the oldest version you allow is a
   promise.
4. Keep the tests of an old version passing for as long as it is allowed.

`npm run compat:host` downloads what the desktop published. It fails when the copy here differs, or when this extension is outside the allowed versions.

## Fill with the real desktop

Use a throwaway vault and a desktop you can see. Set `SESAME_NATIVE_HOST_TEST=1` and `SESAME_MANUAL_NATIVE_FILL=1` for the test of the registered helper. It
opens a fresh browser profile and waits for you.

1. On the desktop, open **Settings**, **Browser** and choose **Pair**.
2. In the browser, choose **Pair with desktop**.
3. Compare the two codes. Approve on the desktop only if they match. If they differ, cancel and stop.
4. In the browser, choose **Codes match**.
5. The test saves and fills a made-up login. Approve only the requests for the local test site.

## Releasing to the stores

1. Set the version in `package.json`, and run `npm run version:sync`. It updates the lockfile and all three manifests.
2. Open a pull request. `npm run ci` must pass.
3. Tag `v<version>` on `main`. The release workflow builds the packages for Chrome, Edge and Firefox, notes their SHA-256 digests and the list of
   libraries, and drafts a GitHub pre-release.
4. **Try the Chrome and Edge packages and the Chromium download by hand** in a clean profile, before you upload or publish anything. No test replaces
   installing it from the store.
5. **Try an update too.** Replace an unpacked folder in the same profile, and test before you choose Reload, because Chrome can show the new version while the old
   script still runs. Lock Sesame, ask for a fill, unlock, and check that the desktop asks about the right website.
6. Check the identity of every package against the contract. The desktop accepts exactly one Chromium ID and one Firefox ID.
7. Upload `sesame-extension-<version>-chrome.zip` to the Chrome Web Store. The store refuses the one that ends in `-chromium.zip`, because that one carries
   the `key` for installing by hand.
8. Once it is live, compare the store's download with the code:

   ```bash
   node scripts/check-store-zip.mjs --zip <downloaded zip> --browser chrome --revision v<released version>
   ```

   Use the version that the store serves, which can be older than `main`. It builds that version again and lists every file that differs. The store
   signs the outer file again, so only the files inside and the manifest are compared.

## Found a security problem?

Don't open a public issue. Follow [SECURITY.md](SECURITY.md).
