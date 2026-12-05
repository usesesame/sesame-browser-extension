# Sesame browser helper design

Status: pre-release integration for Windows and Linux. Page filling works today between the Chromium extension and a running desktop app of version 0.4.1 or later. Desktop 0.3.0 also answers the copy downloaded from the extension releases, but it does not trust the Chrome Web Store copy. The Windows installers and the Linux deb and rpm packages bundle the native-messaging host, and Sesame registers and repairs the current-user Chrome and Edge connection automatically at startup without administrator access or user-run scripts. The Linux AppImage copies its host to a private folder under the user's data directory and registers that copy, and the app checks the copied host by the contents of its executable. The browser extension still requires ordinary user-confirmed browser installation, and it has not been independently audited or approved for store publication.

## Boundary

The unlocked vault may be read only by the desktop application. The browser helper reaches it over Chromium native messaging and a private local channel, which is a named pipe on Windows and a Unix socket on Linux. There is no localhost HTTP server, network listener, cloud-vault request, web vault, or web-page message bridge.

The extension holds the `activeTab`, `contextMenus`, `nativeMessaging`, `scripting`, and `storage` permissions. Opening the popup grants a narrow, temporary look at the active page. That look reports capped field counts and a form classification only; it does not read field values, page text, form actions, paths, query strings, cookies, or storage. During one-time onboarding the user can grant optional access to all HTTPS pages, so the inline control is available without per-site setup. Extension storage keeps only the first-run preference and the exact origins where the user explicitly paused that control; it never contains credentials or visited-site history.

## Inline overlay

After the one-time HTTPS grant, the dynamically registered `content-overlay.js` script is available across websites. It shows a small "Fill with Sesame" control only when a safe field receives focus, and a "Fill code" button when the focused field is a one-time code target. Before it attaches, the overlay asks the background worker for an exact-origin pause decision, and if that policy cannot be verified, the control stays hidden. It is a trigger and status surface only, never reads or transmits field values, and lives in a closed shadow root so the page cannot read its UI. The shadow host pins itself with `:host { all: initial; opacity: 1 !important }` next to the design tokens and releases nothing until an IntersectionObserver v2 `trackVisibility` reading stays visible for at least 100 ms, re-armed after every top-layer change, so the control stays disabled while it is covered, transparent or animated. Every release action also rechecks the host and its ancestors, the element under the pointer and that the click is trusted, then takes a fresh visibility reading and releases only if it is still visible. That reading catches a cover revealed by a stylesheet change, which no DOM observer sees. A cover shown for less than one reading interval of about 100 ms and removed when the click starts is not caught. A page popover, modal dialog, fullscreen element, or a browser without the v2 API keeps the release controls disabled and points the user at the popup. Extension pages refuse to mount inside a frame. Clicking the control starts the same fill flow that the popup or `Alt+Shift+L` on Windows and Linux or `Command+Shift+L` on Mac starts: the request still binds to the active tab and exact origin, the desktop app must still approve it, and the strict origin relationship is rechecked before any credential is written. The page itself cannot start a fill because the extension exposes no externally connectable surface. Registration is synchronized on install, startup, and browser permission changes; explicit pause exceptions affect only the inline control.

Saving a password the person typed is explicit. A successful fill arms the active tab in memory with its page origin and a ten-minute TTL, and the popup offers "Save this login" only while that arm is live. The arm drops on tab close or cross-origin navigation. While armed, the popup may ask `src/content/signup-capture.ts` to read a registration or password-change form, and that helper reads nothing until the popup asks. The background validates the capture against the delivering frame origin, refuses an unarmed save, and the save goes through desktop approval. A password Sesame creates is never saved this way, because the desktop already holds it. From desktop 0.6.0 the save approval has a "Never for this site" button, which adds the page origin to a list the person can edit in the desktop Settings. The desktop answers a save, create or change request from a site on that list as declined before any approval opens, and the extension shows the same message as for a declined approval.

The native-messaging manifest is pinned to the fixed development extension ID. The short-lived `sesame-browser-host` process validates and relays a closed protocol, and it does not open or decrypt the vault itself. Vault matching and approval belong to the running Sesame app.

## Fill flow

1. The user opens the extension popup, clicks the inline overlay on a focused sign-in field, presses `Alt+Shift+L` on Windows and Linux or `Command+Shift+L` on Mac, or chooses **Fill with Sesame** from the field's context menu. A capability probe reports whether the native host and desktop broker are present.
2. The extension inspects the active tab for one plausible sign-in surface. It supports conservatively classified username-only, password-only, and combined login steps, and fails closed on multiple forms, registration fields, and password-change fields.
3. The user clicks **Fill this page**. The helper then checks autocomplete hints, static form attributes, and labels on related submit controls to reject signup and password-change surfaces. A password field without autocomplete hints fills only when the form names itself a sign-in form or holds nothing but one username field followed by that password field, so a sign-in form in any language works. It never reads current input values or sends those markers away. A page loading, or the popup opening, is never enough on its own to start a fill.
4. The extension binds the request to the active tab, window, exact normalized origin, and a random token held in that document's isolated execution world.
5. The native host relays `{version, type: "fill", requestId, origin, fields}` to the running desktop app over the local channel. `fields` is `username`, `password`, or `both`, based on the bound step. The request carries no page contents or current input values.
6. Sesame compares the requested origin with saved login URLs, preferring exact origins. A bare hostname and its single `www` form may match when scheme and effective port are identical, and the approval dialog identifies this convenience match and shows the saved origin. Parent domains, other subdomains, different schemes, and different ports are not treated as equivalent. The one exception is a login the person has set to "Whole site" in the desktop: it also matches another host with the same scheme, port and registrable domain, the desktop sends that `site` match only in a reply to a protocol v7 fill, and the approval dialog says the login matched by site and shows the saved origin. A login set to "Never fill" is never offered on any page, so the page gets the answer it would get with no saved login. A near miss that resembles one saved host answers with the `lookalike` reason and releases nothing; the warning names that host and changes nothing about which origin can fill.
7. Before bringing its window forward, Sesame stores the bounded, secret-free approval metadata as a pending desktop request. The renderer receives an immediate event and also reconciles that pending request, so a listener race or renderer reload cannot leave a live approval invisible. The user selects a login when needed and explicitly approves the request. Approval expires after 30 seconds.
8. Before releasing a credential, the desktop rechecks the peer process, vault session, request binding, selected entry, and the same strict origin relationship. A lock, vault change, disconnect, timeout, replay, or changed login fails closed.
9. The extension rechecks the active tab, window, origin, same-document token, and prepared step mode. It writes only the field values present in that step and dispatches ordinary `input` and `change` events.
10. Sesame never submits the form, clicks a button, presses Enter, or sends a synthetic keyboard action. The user reviews the page and signs in.

One-time codes are a separate surface. When the focused field is a single one-time code field or a split group of three to eight single-character boxes, the inline control offers **Fill code**. The action binds the same active tab, window, exact origin, document token, and prepared surface kind, then asks the desktop for a code for that origin over protocol v4. The desktop offers only logins that match that origin under their rule, which is the saved origin or, for a "Whole site" login, the same site, and that have a usable one-time secret. It requires a fresh approval every time, recomputes the origin match under the vault lock, and releases the derived digits with their remaining window. The extension writes the code into the single field or one digit per split box, drops it from the call stack, and hides the control after a few seconds. The code never reaches the clipboard, extension storage, diagnostics, or logs, and the extension still never submits or clicks.

Only one pending fill request is allowed between the browser and desktop. Chrome closes an action popup when focus moves to the desktop approval, so a request that has already started continues in the extension background worker. Losing the native connection, a navigation or close of the tab it is bound to, a change to the inline settings or site permissions, and the 35 second wait, which outlasts the desktop's 30 second approval window, each cancel it. A fill request is sent again only once, at protocol v5, and only after the native host answers a v7 request with the exact error "Unsupported protocol version.", which a desktop before 0.6.0 returns before any approval opens. Nothing else retries a fill. The active tab, exact origin, and per-document token are checked again before any field is changed.

## Registration flow

Registration is handled separately from saved-login filling. Page inspection tells registration apart from sign-in and password-change surfaces using visible password-field counts and standard field metadata. An explicit **Create password** action asks the desktop for a new login. After the person approves it in the desktop, the desktop makes the password, saves a login for the page origin with the chosen email or username when one was picked, and answers with the password, a random handle, and that chosen email or username on protocol v9. The extension fills the visible email or username field and up to three password and confirmation fields of one form, keeping only the handle. It never makes a password itself, never copies one, and never clicks or submits. A **Create password** request from the inline control acts only on the tab whose top frame sent it, and only while that tab is the active one. When a sign-up was created without an email or username, the extension keeps a submitted form's visible username in worker memory only and never in `chrome.storage`, so **The site accepted it** can still name the login even after the page navigates.

A password-change form is a distinct surface with one current-password field and one or two new-password fields. An explicit **Change password** action asks the desktop to change the saved login for the page origin. In the desktop approval the person picks the login. The desktop then makes the new password and saves it to that login, keeping the old one in the login's history, before it answers with both passwords and a handle. The extension fills the current field and the new and confirmation fields. The two values never cross fields, and a field with no current or new marker makes the surface ambiguous and is refused.

When a field that will take the new password sets a `maxlength`, the extension uses the smallest limit among the new and confirmation fields. If that limit is shorter than the password it would ask for, it asks for a character password of that length instead, and if the limit is under 16 characters it does not start the request and tells the person the site's limit is too short. The extension also refuses to write a new password that is longer than a field's limit at fill time.

The extension waits 40 seconds for a change or create answer, which is longer than the desktop's 30 second approval window, so an approval in the last second still reaches the page. A desktop before protocol 8 either answers "Unsupported protocol version." or fails to parse the new request fields and closes the connection without an answer. The capabilities answer does not report the desktop's protocol version, so the extension treats both the same way and asks the person to update the desktop app.

After a change or a sign-up the extension reports whether it filled the page. Nothing the extension sends changes which password a login holds. The desktop shows the change until the person keeps it or goes back to the old password there, and it never drops it on its own. The handle lives in worker memory and in `chrome.storage.session` under the tab, together with the origin, the kind and the time. It is not a credential: it releases no secret, works only for its origin, and expires after 24 hours. Content scripts cannot read session storage, and nothing widens its access level.

## Wire contract

Every native message is versioned, request-bound, length-limited, and decoded with a closed schema.

The desktop-owned canonical contracts are under
`src-tauri/contracts/browser/`. The independently buildable extension uses the
byte-identical, source-commit-stamped snapshots under
`contracts/browser/v1/` through `contracts/browser/v9/`; it does not import the
desktop implementation or download a contract at build or runtime. General
operations use protocol v1. Card filling uses the narrow protocol v2 contract.
Login filling uses protocol v7 and falls back to v5 for a desktop older than 0.6.0.
Creating passwords uses protocol v9 with fallback to v8 on older desktops, and changing passwords uses protocol v8. A desktop without v8 either answers "Unsupported protocol version." or closes the connection without an answer, and in both cases the extension asks the person to update Sesame, with no fallback. One-time codes use protocol v4. The capability probe uses protocol v9 with fallback to v6 on older desktops; v9 adds a boolean `locked` field when the desktop is running. Against a desktop older than 0.3.0 the v6 probe also fails as a protocol mismatch and the extension asks the user to update the desktop app. When a user-initiated action finds the desktop closed, the extension sends `activate` once, polls capabilities for up to 20 seconds, and retries the action once; when the desktop is running and locked, the desktop brings its window forward and waits up to 60 seconds for unlock before opening the approval.

With a desktop older than 0.6.0, extension 0.3.1 and later fill logins that match their saved address after the v5 retry, and ask the person to update Sesame before they create or change a password. An extension older than 0.3.0 fills only at v5, so with desktop 0.6.0 it gets exact and `www` matches, a "Whole site" login fills only on its saved address, a "Never fill" login is never offered, and it cannot create or change passwords.

- Capability request: `{version, type: "capabilities", requestId}` at version 9 with fallback to version 6.
- Capability response: `{version, type: "capabilities", requestId, installed, desktopAvailable}` at version 6, plus optional boolean `locked` at version 9 when `desktopAvailable` is `true`.
- Activation request: exactly `{version, type: "activate", requestId}`. It contains no site or credential fields. A running desktop focuses its main window; when the desktop is closed, the registered native helper may start only the sibling Sesame executable from its own install directory.
- Activation response: exactly `{version, type: "activated", requestId, opened}`. Activation never starts, retries, or resumes a fill request.
- Fill request: `{version: 7, type: "fill", requestId, origin, fields}`. `origin` is a normalized origin, not a hostname or full URL. `fields` is optional and means `both` when omitted. Version one requests without `fields` and version three requests are refused.
- A desktop older than 0.6.0 answers a version 7 fill with the error "Unsupported protocol version." at version 7, from the native host before the desktop sees the request, so no approval opens and no credential crosses. Only that exact answer makes the extension send the same fill once more at version 5, with a new `requestId` and the same origin and fields. The capability reply is the same at both desktop versions, so this answer is the only signal, and the extension keeps no memory of it between fills.
- Successful fill response contains exactly the requested slice: `username`, `password`, or both credential fields, plus `version`, `type`, `requestId`, and `matchKind`. `matchKind` is `exact`, `wwwAlias` or `site`, naming the rule the desktop enforced before it released the credential. `site` means the page shares a registrable domain with a saved address and the login's rule is "Whole site", and the extension accepts it only in a reply to a version 7 request. The reply never names the saved address, which the desktop shows only in its approval window. The explanation is additive: it never changes which origin can fill, and the desktop recomputes the rule when it releases the credential.
- Unavailable response: exactly `{version, type: "fill-unavailable", requestId, reason}`, where `reason` is from a small allowlist. When `reason` is `lookalike`, the response also carries exactly one `lookalike` field: the one stored host the requested page resembles, normalized to a lowercase origin host and bounded to 128 characters with no control character and no path, query, or userinfo. No credential is released on that path.
- The lookalike warning is advisory. It never produces a fill, never relaxes the exact-origin rule, and never carries a credential or more than one stored host. The named host is the user's own data and is already shown in the normal approval list, so the warning treats it as untrusted display text: the extension normalizes it for display, bounds it, and renders it as text, never as markup.
- Identity request: `{version, type: "identity", requestId, origin, fields}`,
  where `fields` is a unique comma-separated subset of the nine allowlisted
  identity keys. A successful response is exactly `{version, type:
  "identity", requestId, identity}`, with a nested `identity` object whose keys
  exactly match that request.
- Card request: `{version: 2, type: "card", requestId, origin, fields}`,
  where `fields` is a unique comma-separated subset of the five allowlisted
  card keys. The response contains exactly those requested card fields.
- One-time code request: `{version: 4, type: "totp", requestId, origin}`.
  `origin` is a normalized origin, not a hostname or full URL. The request
  carries no page contents, no current input values, and no seed.
- Successful one-time code response contains exactly `{version, type: "totp",
  requestId, code, remainingSeconds}`. `code` is the derived digits only, never
  the seed, and `remainingSeconds` is the time left in the window that
  produced it.
- One-time code unavailable response: exactly `{version, type:
  "totp-unavailable", requestId, reason}`, where `reason` is from the same
  allowlist as the other operations.
- Save request: `{version, type: "save", requestId, origin, kind, password}`
  with optional bounded `title` and `username`; `kind` is exactly `new` or
  `update`. Success is exactly `{version, type: "saved", requestId, saved:
  true}`.
- Change and create requests: `{version: 8, type: "change", requestId, origin, style, size}` for password changes, and `{version: 9, type: "create", requestId, origin, style, size}` with fallback to version 8 for registration. They never carry a password. A change answer is exactly `{version, type: "changed", requestId, currentPassword, newPassword, handle, matchKind}` and a create answer is `{version, type: "created", requestId, password, handle}` with optional `username` at version 9.
- Pending request: `{version: 8, type: "pending", requestId, origin, handle, action}` with `action` `filled`, `notFilled` or `accepted`, and an optional `username` of at most 4096 UTF-8 bytes only with `accepted`. A username that is longer or holds a control or format character is left out of the report. The answer is exactly `{version, type: "pending-state", requestId, state}`. An unknown, foreign, expired or misplaced handle answers `unknown`.
- Protocol errors use a length-limited `error` response and never carry credentials.

Credential fields are length-limited and an empty password is rejected. A response with an unknown or extra field, including vault data, is rejected. A one-time code is accepted only in a response to a version four one-time code request, and only as one to nine digits with a bounded remaining window. Capability responses cannot carry credentials.

## Local transport

On Windows, the desktop broker creates a named pipe bound to the current Windows account and logon session. Its protected access-control list permits only that account and LocalSystem, rejects remote clients, requests the first pipe instance, and uses bounded frames and timeouts. Both sides verify the expected executable path and logon session of the process at the other end before accepting credential traffic.

On Linux, the desktop broker binds a Unix socket in a directory with mode 0700 and gives the socket mode 0600. Both sides check that the process at the other end runs as the same user. The desktop also checks that the helper runs from the expected executable, by path for the deb and rpm and by contents for the AppImage, and records its start time so a replaced process is detected. The helper cannot check the desktop's executable, because the desktop hides it from other processes to protect the unlocked vault, so it trusts whichever process of the same user owns the private socket.

These checks reduce accidental exposure and cross-process confusion. They do not make the channel a security boundary against malware already running as the same user. A compromised browser, extension process, desktop process, operating system, or same-user process with equivalent access is outside the supported threat model.

## Native host registration

The native host ships with the desktop app, which writes the host manifest for each supported browser on every start, so a missing or stale registration repairs itself. On Windows it uses the current-user registry keys such as `HKCU\Software\Google\Chrome\NativeMessagingHosts\app.usesesame.browser`. On Linux the manifests live in `~/.config/{google-chrome,chromium,net.imput.helium,microsoft-edge}/NativeMessagingHosts/` and `~/.mozilla/native-messaging-hosts/`, and the deb and rpm install `sesame-browser-host` beside `/usr/bin/sesame`. Uninstalling the desktop removes the registration, and the extension then reports `host-not-found`. Each manifest allows only the pinned extension ids and never an arbitrary id or a debug host.

For local development on Windows, `.\install-native-host.ps1 -HostPath C:\path\to\sesame-browser-host.exe` registers a host you built and `.\uninstall-native-host.ps1` with the same path removes it. The helpers ask the host binary to write its own registration, refuse a debug binary unless `-AllowDebugHost` is given, and need the host to sit beside `sesame.exe`.

## Secret handling limits

Passwords are returned only after desktop approval and only for the pending request. The extension does not write credentials to extension storage, diagnostics, or logs. A password the desktop creates exists in the extension only while it fills the page, and the extension never copies it. The desktop app offers the copy. Candidate lists remain in the desktop app and contain only login id, title, and username. One-time codes follow the same rule as passwords: they exist only in the approved fill call stack, and they reach neither the clipboard nor extension storage.

While the approved fill is delivered, credentials necessarily exist briefly as Rust and JavaScript values. Rust response buffers use zeroizing wrappers where practical, but JavaScript strings cannot be reliably wiped. The design therefore promises no persistence or intentional logging, rather than perfect memory erasure.

## Development and release limits

The supported helper targets Chrome and Edge on Windows and on Linux. An
experimental Firefox package is built and identity-checked against the pinned
Gecko id, but no test runs it in Firefox, and Firefox store publication and
native-host validation remain release gates. Ordinary site filling is
restricted to HTTPS origins under the narrow bare-hostname/`www` equivalence
and the "Whole site" match described above; any loopback-only development exception is not a shipping
guarantee. Signed-store distribution, installer upgrade and removal tests,
clean-profile verification, browser-version compatibility testing,
accessibility testing, and an independent security assessment remain release
gates.

Do not publish or recommend this development helper for primary credentials. Test it with disposable entries and keep an independent encrypted backup.
