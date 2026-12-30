<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import {
    activateInlineButton, inlineButtonRegistered, clearPausedSites, GLOBAL_HTTPS_PATTERN, inlinePermissionMode, loadInlineSettings,
    removeAllInlinePermissions, removeLegacySitePermissions, setSitePaused,
    setCardSuggestionsEnabled, setPasskeysEnabled, type InlineSettings,
  } from '../permissions/inline-access'
  import { safeDiagnosticText } from '../protocol/diagnostics'
  import { desktopStateFromResponse, needsPairing, type DesktopState } from '../onboarding/readiness'
  import { presentConnection, READY_PRESENTATION, CHECKING_PRESENTATION } from '../protocol/connection-presentation'
  import Shortcuts from '../shared/Shortcuts.svelte'
  import { SESAME_LINKS } from '../shared/links'
  import { HELP_LINKS } from './help-links'
  import Icon from '../shared/Icon.svelte'
  import { startPairing } from '../platform/paired-port'
  import { profileKeys } from '../platform/pairing'
  import Mark from '../shared/Mark.svelte'
  import Switch from './Switch.svelte'

  let pairing: AbortController | undefined
  let code = ''
  let pairMessage = ''
  let pendingKeys: Awaited<ReturnType<typeof profileKeys>>
  let savingPair = false
  let expiry: ReturnType<typeof setTimeout> | undefined

  function clearPairing() {
    clearTimeout(expiry)
    pairing?.abort()
    pairing = undefined
    code = ''
    pendingKeys = undefined
    pairMessage = ''
  }

  function cancelPairing() {
    clearPairing()
    pairMessage = 'Pairing cancelled. To try again, choose Pair browser in desktop Settings first.'
  }

  onDestroy(clearPairing)

  async function begin() {
    if (pairing) return
    const attempt = new AbortController()
    pairedHere = false
    pairing = attempt
    pairMessage = 'Connecting to Sesame…'
    expiry = setTimeout(() => {
      clearPairing()
      pairMessage = 'Pairing expired. Start again in desktop Settings.'
    }, 120_000)
    try {
      const offer = await startPairing(attempt.signal)
      if (attempt.signal.aborted) return
      code = offer.code
      pairMessage = 'Compare this code with the desktop prompt. Approve on desktop only if they match.'
      const keys = await offer.finish()
      if (attempt.signal.aborted) return
      pendingKeys = keys
      pairMessage = 'Confirm only if you saw this same code and approved it in the Sesame desktop app.'
    } catch {
      if (attempt.signal.aborted) return
      clearPairing()
      pairMessage = 'Could not pair. Unlock the desktop app and choose Pair browser in Settings again.'
    }
  }

  async function savePairing() {
    if (!pendingKeys || savingPair) return
    savingPair = true
    clearTimeout(expiry)
    try {
      await profileKeys(pendingKeys)
      clearPairing()
      pairedHere = true
      desktop = { status: 'checking' }
      diagnostic = undefined
      if (checking) checkAfterPairing = true
      else await checkDesktop()
    } catch {
      clearPairing()
      pairMessage = 'This browser could not save the pairing. Start again.'
    } finally {
      savingPair = false
    }
  }

  let settingsRevision = 0
  let preferencesRevision = 0
  let pairedHere = false
  let accessMessage = ''
  let activationFailed = false
  let enabled = false
  let legacyAccess = false
  let pausedOrigins: string[] = []
  let working = false
  let status = ''
  let cardSuggestionsEnabled = true
  let passkeysEnabled = false
  let desktop: DesktopState = { status: 'checking' }
  let checking = false
  let checkAfterPairing = false
  let opening = false
  let diagnostic: Record<string, unknown> | undefined
  let copied = false

  const setupGuideUrl = chrome.runtime.getURL('onboarding.html')
  const shortcutsUrl = navigator.userAgent.includes('Edg/') ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts'

  function openShortcuts() {
    void chrome.tabs.create({ url: shortcutsUrl }).catch(() => {
      status = 'Open your browser extension settings and choose Keyboard shortcuts.'
    })
  }

  $: offerAccess = pairedHere && desktop.status === 'ready' && !enabled && !legacyAccess
  $: connection = desktop.status === 'ready'
    ? READY_PRESENTATION
    : desktop.status === 'checking' ? CHECKING_PRESENTATION : presentConnection(desktop.code)

  $: statusFailed = /^(Could not|Open )/.test(status)

  onMount(() => {
    void refresh()
    void checkDesktop()
    const recheck = () => {
      if (!working) void refresh()
      if (!pairing) void checkDesktop()
    }
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  })

  async function checkDesktop() {
    if (checking) return
    checking = true
    try {
      const response = await Promise.race([
        chrome.runtime.sendMessage({ type: 'sesame:connect', force: true }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 9_000)),
      ])
      if (checkAfterPairing) return
      desktop = desktopStateFromResponse(response)
      if (!pairing && desktop.status === 'ready') pairMessage = ''
      diagnostic = (response as { diagnostic?: Record<string, unknown> } | undefined)?.diagnostic
    } catch {
      if (checkAfterPairing) return
      desktop = { status: 'blocked', code: 'extension-response-timeout' }
      diagnostic = undefined
    } finally {
      checking = false
      if (checkAfterPairing) {
        checkAfterPairing = false
        void checkDesktop()
      }
    }
  }

  async function copyDetails() {
    if (!diagnostic) return
    try {
      await navigator.clipboard.writeText(safeDiagnosticText(diagnostic))
      copied = true
      setTimeout(() => { copied = false }, 1_500)
    } catch {
      status = 'Could not copy the details.'
    }
  }

  async function openDesktop() {
    if (opening) return
    opening = true
    status = ''
    try {
      const result = await chrome.runtime.sendMessage({ type: 'sesame:open-desktop' })
      status = result?.state === 'opened'
        ? 'Unlock Sesame, then check again.'
        : 'Open Sesame from your desktop.'
    } catch {
      status = 'Open Sesame from your desktop.'
    } finally {
      opening = false
    }
  }

  function applyPreferences(settings: InlineSettings) {
    pausedOrigins = settings.pausedOrigins
    cardSuggestionsEnabled = settings.cardSuggestionsEnabled
    passkeysEnabled = settings.passkeysEnabled
    preferencesRevision++
  }

  async function refresh() {
    const revision = ++settingsRevision
    const preferencesAtStart = preferencesRevision
    try {
      const [permissions, settings] = await Promise.all([chrome.permissions.getAll(), loadInlineSettings()])
      const mode = inlinePermissionMode(permissions.origins)
      const failed = mode === 'global' && !await inlineButtonRegistered()
      if (revision !== settingsRevision) return
      if (enabled !== (mode === 'global') || activationFailed !== failed) {
        accessMessage = failed ? 'Sesame could not start the login button.' : ''
      }
      activationFailed = failed
      enabled = mode === 'global'
      legacyAccess = mode === 'legacy-sites'
      if (preferencesAtStart === preferencesRevision) applyPreferences(settings)
    } catch {
      if (revision === settingsRevision) status = 'Could not load the current settings.'
    }
  }

  async function toggleCardSuggestions() {
    if (working) return
    working = true
    try {
      applyPreferences(await setCardSuggestionsEnabled(!cardSuggestionsEnabled))
      status = cardSuggestionsEnabled ? 'Card suggestions are available on secure checkout forms.' : 'Card suggestions are disabled.'
    } catch { status = 'Could not change card suggestions.' }
    finally { working = false }
  }

  async function togglePasskeys() {
    if (working) return
    working = true
    try {
      applyPreferences(await setPasskeysEnabled(!passkeysEnabled))
      status = passkeysEnabled ? 'Reload open pages to use passkeys there.' : 'Your browser handles passkeys again.'
    } catch { status = 'Could not change passkeys.' }
    finally { working = false }
  }

  async function enableOnWebsites() {
    if (working) return
    working = true
    settingsRevision++
    accessMessage = ''
    try {
      if (!enabled && !await chrome.permissions.request({ origins: [GLOBAL_HTTPS_PATTERN] })) {
        accessMessage = 'Website access was not granted.'
        return
      }
      if (legacyAccess) await removeLegacySitePermissions().catch(() => false)
      legacyAccess = false
      const activation = await activateInlineButton()
      enabled = activation !== 'no-access'
      activationFailed = activation === 'retry'
      if (!enabled) accessMessage = 'Check website access and try again.'
      if (activationFailed) accessMessage = 'Sesame could not start the login button.'
    } catch {
      accessMessage = 'Could not change website access.'
    } finally {
      working = false
    }
  }

  async function toggleGlobal() {
    if (working) return
    if (!enabled && !legacyAccess) return enableOnWebsites()
    working = true
    settingsRevision++
    accessMessage = ''
    try {
      await chrome.runtime.sendMessage({ type: 'sesame:detach-inline-overlays' })
      if (!await removeAllInlinePermissions()) throw new Error('permission removal failed')
      enabled = false
      legacyAccess = false
      activationFailed = false
      await chrome.runtime.sendMessage({ type: 'sesame:sync-inline-overlay' })
    } catch {
      accessMessage = 'Could not change website access.'
    } finally {
      working = false
    }
  }

  async function resume(origin?: string) {
    if (working) return
    working = true
    try {
      applyPreferences(origin ? await setSitePaused(origin, false) : await clearPausedSites())
      await chrome.runtime.sendMessage({ type: 'sesame:sync-inline-overlay' })
      status = origin ? `Sesame resumed on ${new URL(origin).hostname}.` : 'All paused sites were resumed.'
    } catch {
      status = origin ? 'Could not resume that site.' : 'Could not resume the paused sites.'
    } finally {
      working = false
    }
  }
</script>

<div class="page">
  <header>
    <Mark size={44} />
    <h1 class="title">Sesame settings</h1>
  </header>

  <main class="sheet">
    <section class="connection panel" class:ok={desktop.status === 'ready'} class:warn={desktop.status === 'blocked'} aria-live="polite">
      <div class="state">
        {#key desktop.status}<span class="sign">{#if desktop.status === 'checking'}<span class="spinner"></span>{:else}<Icon name={desktop.status === 'ready' ? 'check' : 'alert'} size={22} drawn={desktop.status === 'ready'} />{/if}</span>{/key}
        <div class="copy">
          <strong>{connection.title}</strong>
          {#if connection.message && !needsPairing(desktop)}
            <p>{connection.message}</p>
          {/if}
        </div>
      </div>
      <div class="actions">
        {#if desktop.status !== 'ready'}
          {#if connection.action === 'install' || connection.action === 'update'}
            <a class="btn primary" href={SESAME_LINKS.desktopReleases} target="_blank" rel="noopener noreferrer">{connection.actionLabel}</a>
          {:else if connection.action === 'open-desktop'}
            <button class="btn primary" type="button" disabled={opening} on:click={openDesktop}>{opening ? 'Opening…' : connection.actionLabel}</button>
          {:else if connection.action === 'reload'}
            <button class="btn primary" type="button" on:click={() => chrome.runtime.reload()}>{connection.actionLabel}</button>
          {/if}
        {/if}
        <button class="btn" type="button" disabled={checking} on:click={checkDesktop}>{checking ? 'Checking…' : 'Check again'}</button>
        {#if desktop.status !== 'ready' && diagnostic}<button class="btn" type="button" on:click={copyDetails}>{copied ? 'Copied' : 'Copy details for support'}</button>{/if}
      </div>
    </section>

    <section>
      <h2>Browser pairing</h2>
      <div class="panel list">
        <div class="row pairing">
          <div class="copy" aria-live="polite">
            {#if code}<strong class="code">{code}</strong>{/if}
            {#if pairMessage}
              <p>{pairMessage}</p>
            {:else if desktop.status === 'ready'}
              <p>This profile is paired.</p>
            {:else if desktop.status === 'checking' && pairedHere}
              <p>Pairing saved. Checking the connection…</p>
            {:else}
              <p>In desktop Settings, choose Browser, then Pair browser. Choose Pair with desktop here and compare all three groups of characters.</p>
            {/if}
          </div>
          <div class="actions">
            {#if pairing}
              {#if pendingKeys}<button class="btn primary" type="button" disabled={savingPair} on:click={savePairing}>Codes match</button>{/if}
              <button class="btn" type="button" disabled={savingPair} on:click={cancelPairing}>Cancel</button>
            {:else}
              <button class="btn" class:primary={needsPairing(desktop)} type="button" on:click={begin}>{desktop.status === 'ready' ? 'Pair again' : 'Pair with desktop'}</button>
            {/if}
          </div>
        </div>
      </div>
    </section>

    <section>
      <h2>Website access</h2>
      <div class="panel list">
        <div class="row" class:offer={offerAccess}>
          <div class="copy">
            <strong>Show Sesame on websites</strong>
            {#if !activationFailed}
              <p>{enabled ? 'Click a login field on an HTTPS site to see Fill with Sesame.' : legacyAccess ? 'Upgrade from selected sites to all HTTPS sites.' : 'Allow access to all HTTPS sites to see Fill with Sesame beside login fields.'}</p>
            {/if}
            {#if accessMessage}<p class="trouble" role="status">{accessMessage}</p>{/if}
          </div>
          {#if offerAccess}
            <button class="btn primary" type="button" disabled={working} on:click={enableOnWebsites}>Enable on websites</button>
          {:else}
            {#if legacyAccess || activationFailed}
              <button class="btn" type="button" disabled={working} on:click={enableOnWebsites}>{activationFailed ? 'Try again' : 'Upgrade'}</button>
            {/if}
            <Switch checked={enabled || legacyAccess} disabled={working} label="Show Sesame on websites" onToggle={toggleGlobal} />
          {/if}
        </div>
        <div class="row">
          <div class="copy">
            <strong>Suggest cards on checkout forms</strong>
            {#if cardSuggestionsEnabled}<p>Approve each fill in the desktop app.</p>{/if}
          </div>
          <Switch checked={cardSuggestionsEnabled} disabled={working} label="Suggest cards on checkout forms" onToggle={toggleCardSuggestions} />
        </div>
        <div class="row">
          <div class="copy">
            <strong>Use Sesame for passkeys</strong>
            <p>{enabled ? 'Approve each one in the desktop app. Choose Not now there to use your browser instead.' : 'Turn on Show Sesame on websites first.'}</p>
          </div>
          <Switch checked={enabled && passkeysEnabled} disabled={working || !enabled} label="Use Sesame for passkeys" onToggle={togglePasskeys} />
        </div>
      </div>
      {#if pausedOrigins.length > 0}
        <div class="head">
          <h3>Paused sites</h3>
          {#if pausedOrigins.length > 1}<button class="btn small" type="button" disabled={working} on:click={() => resume()}>Resume all</button>{/if}
        </div>
        <ul class="panel list">
          {#each pausedOrigins as origin (origin)}
            <li class="row"><span class="copy">{new URL(origin).hostname}</span><button class="btn small" type="button" disabled={working} on:click={() => resume(origin)}>Resume</button></li>
          {/each}
        </ul>
      {/if}
    </section>

    <section>
      <div class="head">
        <h2>Keyboard</h2>
        <button class="btn small" type="button" on:click={openShortcuts}>Change shortcuts</button>
      </div>
      <div class="panel list keys"><Shortcuts /></div>
    </section>

    <section>
      <h2>Help</h2>
      <ul class="panel list links">
        <li><a href={setupGuideUrl} target="_blank" rel="noopener noreferrer"><span>Setup guide</span><Icon name="external" size={18} /></a></li>
        {#each HELP_LINKS as link (link.href)}
          <li><a href={link.href} target="_blank" rel="noopener noreferrer"><span>{link.label}{#if link.hint}<small>{link.hint}</small>{/if}</span><Icon name="external" size={18} /></a></li>
        {/each}
      </ul>
    </section>
  </main>

  {#if status}{#key status}<p class="toast" class:trouble={statusFailed} role="status"><Icon name={statusFailed ? 'alert' : 'check'} size={20} drawn={!statusFailed} />{status}</p>{/key}{/if}
</div>

<style>
  .page { min-height: 100vh; padding: 0 .5rem .5rem; }
  header { display: flex; max-width: 44rem; align-items: center; gap: var(--space-4); margin: 0 auto; padding: 2.75rem 0 1.75rem; color: var(--frame-ink); }
  h1 { font-size: 2.125rem; line-height: 1.15; }
  main { display: grid; min-height: calc(100vh - 8.25rem); align-content: start; gap: 1.75rem; padding: 2rem max(1rem, calc((100% - 44rem) / 2)) 3rem; animation: sheet-in var(--t-in) var(--glide) both; }
  main > section { display: grid; min-width: 0; gap: .625rem; animation: glide-in var(--t-in) var(--glide) both; }
  main > :nth-child(2) { --from: 1.75rem; }
  main > :nth-child(3) { --from: 2.5rem; }
  main > :nth-child(n+4) { --from: 3.25rem; }
  h2, h3 { font-weight: var(--weight-bold); line-height: 1.3; }
  h2 { font-size: var(--type-4); }
  .head { display: flex; min-height: var(--control-sm); align-items: center; justify-content: space-between; gap: var(--space-3); }
  h3 { margin-top: .25rem; color: var(--text-2); }
  strong { font-weight: var(--weight-medium); }
  .copy { min-width: 0; flex: 1; overflow-wrap: anywhere; }
  .copy p { margin-top: .125rem; color: var(--text-muted); font-size: var(--type-2); line-height: 1.5; }
  .copy p.trouble { color: var(--warn-text); }

  .connection { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3) var(--space-4); padding: var(--space-4) 1.25rem; }
  .state { display: flex; min-width: 0; flex: 1 1 16rem; align-items: center; gap: .75rem; }
  .state strong { font-size: var(--type-4); font-weight: var(--weight-bold); }
  .sign { display: grid; width: 1.375rem; flex: none; place-items: center; color: var(--text-muted); }
  .ok .sign { color: var(--ok-text); }
  .warn { background: var(--warn-bg); box-shadow: none; }
  .warn :is(.sign, strong, p) { color: var(--warn-text); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }

  .list { padding: .1875rem 1.25rem; }
  .row { display: flex; min-height: 3.75rem; align-items: center; gap: var(--space-3) var(--space-4); padding: .625rem 0; }
  .list > * + * { border-top: 1px solid var(--border-soft); }
  .code { display: block; margin: .25rem 0; font: var(--weight-medium) 1.75rem/1.2 var(--font-code); letter-spacing: .04em; animation: glide-in var(--t-in) var(--glide) both; }
  .keys { padding-block: .375rem; }

  .links a { display: flex; min-height: 3rem; align-items: center; justify-content: space-between; gap: var(--space-3); margin: 0 -.5rem; border-radius: var(--radius-md); padding: .375rem .5rem; color: var(--text); font-weight: var(--weight-medium); text-decoration: none; }
  .links a > :global(svg) { flex: none; color: var(--text-muted); transition: transform var(--t-mid) var(--ease-out), color var(--t-fast) ease; }
  .links a:hover > :global(svg) { color: var(--accent-link); transform: translate(.125rem, -.125rem); }
  .links small { display: block; color: var(--text-muted); font-size: var(--type-2); font-weight: var(--weight-regular); }

  .toast { position: fixed; z-index: 2; bottom: 1.75rem; left: 50%; display: flex; width: max-content; max-width: min(34rem, calc(100vw - 2rem)); min-height: 3rem; align-items: center; gap: .6875rem; border-radius: .9375rem; padding: .5rem 1.125rem .5rem .9375rem; color: var(--toast-ink); background: var(--toast); box-shadow: var(--shadow-float); font-weight: var(--weight-bold); translate: -50% 0; animation: toast-in var(--t-in) var(--glide), toast-out .24s var(--leave) 6s forwards; }
  .toast > :global(svg) { flex: none; color: var(--toast-mark); }
  .toast.trouble > :global(svg) { color: var(--toast-trouble); }
  @keyframes toast-in { from { transform: translateY(calc(100% + 2rem)); } }
  @keyframes toast-out { to { visibility: hidden; transform: translateY(calc(100% + 2rem)); } }

  @media (max-width: 640px) {
    .page { padding: 0 .375rem .375rem; }
    header { padding: 1.5rem .625rem 1.25rem; }
    h1 { font-size: 1.625rem; }
    main { min-height: calc(100vh - 6.25rem); gap: 1.5rem; padding: 1rem .75rem 2rem; }
    .pairing, .offer { flex-wrap: wrap; }
    :is(.pairing, .offer) .copy { flex-basis: 100%; }
  }
  @media (prefers-reduced-motion: reduce) {
    .toast { animation: toast-out .01ms linear 6s forwards !important; }
  }
</style>
