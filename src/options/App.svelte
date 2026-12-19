<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import {
    activateInlineButton, inlineButtonRegistered, clearPausedSites, GLOBAL_HTTPS_PATTERN, inlinePermissionMode, loadInlineSettings,
    removeAllInlinePermissions, removeLegacySitePermissions, setSitePaused,
    setCardSuggestionsEnabled, type InlineSettings,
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
      pairMessage = 'This profile is paired.'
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

  onMount(() => {
    void refresh()
    void checkDesktop()
    const recheck = () => {
      if (!working) void refresh()
      if (desktop.status !== 'ready') void checkDesktop()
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

<main class="options">
  <h1><img src="icons/48x48.png" width="36" height="36" alt="" />Sesame settings</h1>

  <section class="connection" class:ok={desktop.status === 'ready'} class:warn={desktop.status === 'blocked'} aria-live="polite">
    <div class="state">
      <Icon name={desktop.status === 'ready' ? 'check' : desktop.status === 'blocked' ? 'alert' : 'refresh'} size={22} />
      <div class="copy">
        <strong>{connection.title}</strong>
        {#if needsPairing(desktop)}
          <p>Unlock Sesame on this computer. If this profile is new, pair it below.</p>
        {:else if connection.message}
          <p>{connection.message}</p>
        {/if}
      </div>
    </div>
    {#if desktop.status !== 'ready'}
      <div class="actions">
        {#if connection.action === 'install' || connection.action === 'update'}
          <a class="btn primary" href={SESAME_LINKS.desktopReleases} target="_blank" rel="noopener noreferrer">{connection.actionLabel}</a>
        {:else if connection.action === 'open-desktop'}
          <button class="btn primary" type="button" disabled={opening} on:click={openDesktop}>{opening ? 'Opening…' : connection.actionLabel}</button>
        {:else if connection.action === 'reload'}
          <button class="btn primary" type="button" on:click={() => chrome.runtime.reload()}>{connection.actionLabel}</button>
        {/if}
        <button class="btn" type="button" disabled={checking} on:click={checkDesktop}>{checking ? 'Checking…' : 'Check again'}</button>
        {#if diagnostic}<button class="btn" type="button" on:click={copyDetails}>{copied ? 'Copied' : 'Copy details for support'}</button>{/if}
      </div>
    {:else}
      <div class="actions"><button class="btn" type="button" disabled={checking} on:click={checkDesktop}>{checking ? 'Checking…' : 'Check again'}</button></div>
    {/if}
  </section>

  <section>
    <h2>Browser pairing</h2>
    <div class="row pairing">
      <div class="copy" aria-live="polite">
        {#if code}<strong>{code}</strong>{/if}
        <p>{pairMessage || 'In desktop Settings, choose Browser, then Pair browser. Pairing again replaces this profile\'s connection.'}</p>
      </div>
      <div class="actions">
        {#if pairing}
          {#if pendingKeys}<button class="btn primary" type="button" disabled={savingPair} on:click={savePairing}>Codes match</button>{/if}
          <button class="btn" type="button" disabled={savingPair} on:click={cancelPairing}>Cancel</button>
        {:else}
          <button class="btn" class:primary={needsPairing(desktop)} type="button" on:click={begin}>{pairedHere ? 'Pair again' : 'Pair with desktop'}</button>
        {/if}
      </div>
    </div>
  </section>

  <section>
    <h2>Website access</h2>
    <div class="row" class:offer={offerAccess}>
      <div class="copy">
        <strong>Show Sesame on websites</strong>
        {#if !activationFailed}
          <p>{enabled ? 'Click a login field on an HTTPS site to see Fill with Sesame.' : legacyAccess ? 'Upgrade from selected sites to all HTTPS sites.' : 'Allow access to all HTTPS sites to see Fill with Sesame beside login fields.'}</p>
        {/if}
        {#if accessMessage}<p role="status">{accessMessage}</p>{/if}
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
    {#if pausedOrigins.length > 0}
      <div class="row">
        <strong class="copy">Paused sites</strong>
        {#if pausedOrigins.length > 1}<button class="btn" type="button" disabled={working} on:click={() => resume()}>Resume all</button>{/if}
      </div>
      <ul class="paused">
        {#each pausedOrigins as origin (origin)}
          <li><span>{new URL(origin).hostname}</span><button class="btn small" type="button" disabled={working} on:click={() => resume(origin)}>Resume</button></li>
        {/each}
      </ul>
    {/if}
  </section>

  <section>
    <div class="section-head">
      <h2>Keyboard</h2>
      <button class="btn small" type="button" on:click={openShortcuts}>Change shortcuts</button>
    </div>
    <Shortcuts />
  </section>

  {#if status}{#key status}<p class="status" role="status">{status}</p>{/key}{/if}

  <section>
    <h2>Help</h2>
    <ul class="links">
      <li><a href={setupGuideUrl} target="_blank" rel="noopener noreferrer">Setup guide</a></li>
      {#each HELP_LINKS as link (link.href)}
        <li><a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>{#if link.hint}<span class="hint">{link.hint}</span>{/if}</li>
      {/each}
    </ul>
  </section>
</main>

<style>
  .options { box-sizing: border-box; max-width: 680px; margin: 40px auto; padding: var(--space-6); border-radius: var(--radius-2xl); background: var(--helper-panel); box-shadow: var(--shadow-raised); }
  h1 { display: flex; align-items: center; gap: var(--space-3); margin: 0; color: var(--helper-heading); font-size: var(--type-6); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.2; }
  .section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: var(--space-3); margin: var(--space-6) 0 var(--space-2); }
  .section-head h2 { margin: 0; }
  h2 { margin: var(--space-6) 0 var(--space-2); color: var(--helper-heading); font-size: var(--type-4); font-weight: var(--weight-bold); }
  strong { color: var(--helper-heading); font-size: var(--type-3); font-weight: var(--weight-medium); }
  p { margin: 2px 0 0; color: var(--text-muted); line-height: 1.5; }

  .connection { display: grid; gap: var(--space-4); margin-top: var(--space-5); padding: var(--space-4) var(--space-5); border-radius: var(--radius-lg); background: var(--helper-field); }
  .connection.ok { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: 0; background: transparent; }
  .connection.ok .actions { padding: 0; }
  .connection.warn { background: var(--warn-bg); }
  .state { display: flex; align-items: flex-start; gap: var(--space-3); min-width: 0; color: var(--text-faint); }
  .state :global(svg) { flex: none; margin-top: 1px; }
  .connection.ok .state { color: var(--ok-text); }
  .connection.warn .state { color: var(--warn-text); }
  .connection.ok strong, .connection.warn strong { color: inherit; }
  .connection.warn p { color: inherit; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); padding-left: calc(22px + var(--space-3)); }

  .row { display: flex; align-items: center; gap: var(--space-4); padding: var(--space-4) 0; border-top: 1px solid var(--border-soft); }
  .copy { flex: 1; min-width: 0; }
  .pairing .actions { padding-left: 0; }
  .pairing strong { font-family: var(--font-code); }

  .paused { margin: 0; padding: 0; list-style: none; }
  .paused li { overflow-wrap: anywhere; display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) 0; border-top: 1px solid var(--border-soft); color: var(--text); font-size: var(--type-3); }

  .btn { display: inline-flex; min-height: var(--control-h-md); align-items: center; justify-content: center; border: 1px solid var(--button-secondary-border); border-radius: var(--control-radius); padding: 0 var(--control-px-md); color: var(--helper-heading); background: var(--button-secondary-bg); box-shadow: var(--button-secondary-shadow); font: var(--control-weight) var(--type-2) var(--font-ui); text-decoration: none; white-space: nowrap; cursor: pointer; transition: var(--control-transition); }
  .btn:hover { background: var(--button-secondary-hover-bg); }
  .btn:active { transform: var(--control-press); }
  .btn:disabled { cursor: wait; opacity: var(--control-disabled); }
  .btn.primary { border-color: transparent; color: var(--helper-action-text); background: var(--helper-action); box-shadow: none; }
  .btn.primary:hover { background: var(--gold); }
  .btn.small { min-height: var(--control-h-sm); padding: 0 var(--control-px-sm); }

  .status { margin: var(--space-4) 0 0; color: var(--accent); font-weight: var(--weight-bold); animation: rise .24s ease, leave .4s ease 6s forwards; }
  @keyframes leave { to { opacity: 0; visibility: hidden; } }
  @keyframes rise { from { opacity: 0; transform: translateY(4px); } }

  .links { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: var(--space-3) var(--space-4); margin: 0; padding: var(--space-3) 0 0; border-top: 1px solid var(--border-soft); list-style: none; }
  .links li:has(.hint) { grid-column: 1 / -1; }
  .links a { justify-self: start; color: var(--accent-link); font-size: var(--type-3); font-weight: var(--weight-medium); }
  .links .hint { display: inline-block; margin-left: var(--space-2); color: var(--text-muted); font-size: var(--type-2); }


  @media (max-width: 600px) {
    .options { margin: 0; padding: var(--space-5) var(--space-4); border-radius: 0; box-shadow: none; }
    .row, .section-head { flex-wrap: wrap; }
    h1 { font-size: var(--type-5); }
    .btn { white-space: normal; }
    .links .hint { display: block; margin: var(--space-1) 0 0; }
    .pairing .copy, .offer .copy { flex-basis: 100%; }
  }
</style>
