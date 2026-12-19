# Contributing to the Sesame browser extension

This repository holds a single product: the Chrome and Edge extension with an
experimental Firefox package. It carries
its own version, lockfile, release cadence, and store review. The vault, the
desktop app, and the native messaging host are not part of it.

## What lives elsewhere

| You want to change | Repository |
| --- | --- |
| Vault, unlock, crypto, backup, import | `usesesame/sesame-desktop` |
| The native messaging host binary and its registration | `usesesame/sesame-desktop` |
| The wire protocol between the extension and the host | `usesesame/sesame-desktop`, then re-vendor here |
| Account API, admin portal, self-hosting | `usesesame/sesame-server` |
| Marketing pages and public documentation | `usesesame/sesame-website` |

The desktop owns the protocol because it owns the host. This repository keeps
tagged, digest-bound copies under `contracts/browser/v1/` through
`contracts/browser/v10/`. Editing the TypeScript types without first landing a
matching tagged contract is a bug rather than a protocol change.

## Your first change

```bash
npm ci
npm run ci
```

`npm run ci` runs from a fresh clone that has no desktop app, no vault, and no
native host installed. It needs Node.js 24.20 and a Chromium for the
real-browser suite. Install one with `npx playwright-core install chromium`,
and set `SESAME_BROWSER_TEST_EXECUTABLE` if it is not on a standard path. Use
`npm run release:check` for a browser-free pass. If the gate fails before you
have touched anything, the problem is your toolchain rather than your change.

Then read:

1. [DESIGN.md](DESIGN.md) for the permissions, the fill flow and the
   protocol boundary.
2. [SECURITY.md](SECURITY.md) for what counts as a vulnerability here.
3. [LOAD-UNPACKED.md](LOAD-UNPACKED.md) for loading a local build.

## Never include secrets

Do not commit or attach real passwords, vaults, exports, PINs, recovery kits,
backup codes, TOTP seeds, or account tokens. Tests, fixtures, and conformance
vectors use fictional data only. A credential must never reach a test log, a
screenshot, an environment variable, or a diagnostic.

## Code rules

Of all the Sesame surfaces, only this extension runs inside a page it does not
control, so its lint rules are stricter than the rest of the product. The rules
are in `eslint.config.js`, each with its reason next to it. In short:

- Credentials live in the active call stack only. Nothing credential-shaped is
  written to `chrome.storage`, a badge, a diagnostic, a console, or an error
  message. `chrome.storage.local` holds inline-control preferences and nothing
  else. `chrome.storage.session` holds only pending-change handles, which
  release no secret. The eslint config's `no-restricted-globals` rule keeps page-origin storage
  out of the extension for the same reason.
- No markup parsing and no runtime code construction in a content script. Build
  nodes.
- Every fill binds one document, one tab, one window, and one normalized
  origin, and rechecks all four before a write.
- The extension never submits a form and never clicks through a login step.

## Before review

Run `npm run verify` before you ask for review, because it runs `npm run ci` and then the dependency audit, which reads what the builds bundled, the same two steps the pull request check runs.

| You changed | Run |
| --- | --- |
| Anything | `npm run verify` |
| `src/protocol/` or `contracts/` | `npm run verify` and `npm run compat:host` |
| `manifests/` | `npm run verify` and load both unpacked builds |

Name the exact commands in the pull request. "Tested" is not an answer.

## Changing the protocol

1. Land the wire change in the desktop repository with a new tagged contract
   directory, for example `contracts/browser/v2/`.
2. Copy that directory here, byte for byte, and record its source commit and
   SHA-256 digests in `SOURCE.json`.
3. Set the compatibility range deliberately. An extension in the store keeps
   talking to hosts users have not updated yet, so the minimum supported host
   version is a support commitment rather than a formality.
4. Keep the old version's tests passing until the range no longer includes it.

`npm run compat:host` downloads the desktop's published fixtures and fails when
the vendored snapshot has drifted or the compatibility range no longer covers
this extension.

## Releasing to the stores

The Chromium download includes the version in the background script filename.
Chrome can show a new version while running the previous script when someone
replaces an unpacked folder. Test an upgrade in the same profile before
choosing Reload. Lock Sesame, request a fill, then unlock and check that the
desktop asks for approval on the original site.

1. Set the version in `package.json` and run `npm run version:sync` to update
   the lockfile and all three browser manifests.
2. Open a pull request. `npm run ci` must pass.
3. Tag `v<version>` on `main`. The release workflow builds the Chrome, Edge,
   and experimental Firefox packages, records their SHA-256 digests, generates
   the dependency SBOM, and drafts a GitHub pre-release with the Chrome store
   package, the Chromium download, the Firefox build and the SBOM.
4. Verify the Chrome and Edge packages and the Chromium download by hand in a
   clean profile before uploading or publishing the draft release. Unit tests and integration builds do not replace either store's
   installation flow.
5. Upload `sesame-extension-<version>-chrome.zip` to the Chrome Web Store
   dashboard. The store refuses `sesame-extension-<version>-chromium.zip`,
   because that copy carries the `key` that gives a side-loaded install its id.
6. The native host pins the Chromium extension identity and the Firefox Gecko
   id with no wildcards. Verify every packaged identity against that contract.
7. After a listing is live, check the store's download against source with
   `node scripts/check-store-zip.mjs --zip <downloaded zip> --browser chrome --revision v<released version>`.
   The check rebuilds the package from the tag of the release that the store
   serves, since the store can serve an earlier release than `HEAD`, and lists
   every file that differs. The store re-signs its container, so the check compares
   the files inside and the manifest.

## Reporting a security issue

Do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## Manual native fill

Use a disposable vault and a visible desktop session for the registered host
test with `SESAME_NATIVE_HOST_TEST=1` and `SESAME_MANUAL_NATIVE_FILL=1`.
The test opens a fresh browser profile. In desktop Settings, choose Browser
and then Pair browser. Click Pair with desktop in the browser. Compare the
two codes and approve on desktop only if they match. Click Codes match in
the browser to finish. If the codes differ, cancel and stop the test.

The test waits for a connected profile before it saves and fills a fictional
login. Approve only the expected requests for the local test site.
