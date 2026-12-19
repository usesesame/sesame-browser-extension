<script lang="ts">
  import { onMount } from 'svelte'
  import { activateInlineButton, inlineButtonRegistered, dismissOnboarding, GLOBAL_HTTPS_PATTERN } from '../permissions/inline-access'
  import { CONNECTION_RESPONSE_TIMEOUT_MS, DESKTOP_RELEASES_URL } from '../protocol/connection-presentation'
  import Shortcuts from '../shared/Shortcuts.svelte'
  import { SESAME_LINKS } from '../shared/links'
  import { desktopStateFromResponse, needsPairing, onboardingView, setupSteps, type DesktopState, type PermissionState } from './readiness'
  import Icon from '../shared/Icon.svelte'

  let permission: PermissionState = 'not-granted'
  let desktop: DesktopState = { status: 'checking' }
  let permissionRevision = 0
  let activationFailed = false
  let working = false
  let checking = false
  let checkAgain = false
  let opening = false
  let status = ''

  $: pairingRequired = needsPairing(desktop)
  $: view = onboardingView(permission, desktop)
  $: steps = setupSteps(permission, desktop)

  onMount(() => {
    void refreshAccess()
    void checkDesktop()
    const recheck = () => {
      if (!working) void refreshAccess()
      if (desktop.status !== 'ready') void checkDesktop()
    }
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  })

  async function refreshAccess() {
    const revision = ++permissionRevision
    const granted = await chrome.permissions.contains({ origins: [GLOBAL_HTTPS_PATTERN] }).catch(() => false)
    const registered = granted && await inlineButtonRegistered()
    if (revision !== permissionRevision) return
    const next = registered ? 'granted' : 'not-granted'
    if (permission !== next || activationFailed) status = ''
    activationFailed = granted && !registered
    permission = next
  }

  async function checkDesktop() {
    if (checking) {
      checkAgain = true
      return
    }
    checking = true
    try {
      do {
        checkAgain = false
        let result: DesktopState
        try {
          const response = await withTimeout(
            chrome.runtime.sendMessage({ type: 'sesame:connect', force: true }),
            CONNECTION_RESPONSE_TIMEOUT_MS,
          )
          result = desktopStateFromResponse(response)
        } catch {
          result = { status: 'blocked', code: 'extension-response-timeout' }
        }
        if (!checkAgain) {
          desktop = result
          if (!needsPairing(desktop)) status = ''
        }
      } while (checkAgain)
    } finally {
      checking = false
    }
  }

  async function retry() {
    status = ''
    await checkDesktop()
    status = desktop.status === 'ready'
      ? 'Sesame is connected.'
      : 'Sesame is still not connected.'
  }

  async function openPairingSettings() {
    if (opening) return
    opening = true
    status = ''
    try {
      await chrome.runtime.openOptionsPage()
    } catch {
      if (pairingRequired) status = 'Open Sesame from your browser extensions menu and choose Options.'
    } finally {
      opening = false
    }
  }

  async function openDesktop() {
    if (opening) return
    opening = true
    status = ''
    try {
      const result = await withTimeout(
        chrome.runtime.sendMessage({ type: 'sesame:open-desktop' }),
        CONNECTION_RESPONSE_TIMEOUT_MS,
      )
      status = result?.state === 'opened'
        ? 'Unlock Sesame, then check again.'
        : 'Open Sesame from your desktop.'
    } catch {
      status = 'Open Sesame from your desktop.'
    } finally {
      opening = false
    }
  }

  async function enableEverywhere() {
    if (working) return
    working = true
    permissionRevision++
    status = ''
    try {
      const granted = activationFailed || await chrome.permissions.request({ origins: [GLOBAL_HTTPS_PATTERN] })
      if (!granted) {
        status = 'Website access was not granted.'
        return
      }
      const activation = await activateInlineButton()
      activationFailed = activation === 'retry'
      permission = activation === 'active' ? 'granted' : 'not-granted'
      if (activation === 'no-access') status = 'Check website access and try again.'
    } catch {
      status = 'The browser could not change website access.'
    } finally {
      working = false
    }
  }

  async function finish() {
    await dismissOnboarding()
    window.close()
  }

  function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('extension response timeout')), timeoutMs)
      promise.then(
        (value) => { clearTimeout(timer); resolve(value) },
        (error) => { clearTimeout(timer); reject(error) },
      )
    })
  }
</script>

<main>
  <div class="card">
    <div class="brand">
      <img class="logo" src="icons/48x48.png" alt="" />
      <span>Sesame</span>
    </div>

    <section aria-live="polite">
      <h1>{view.headline}</h1>
      <p class="lead">{activationFailed && desktop.status === 'ready' ? 'Sesame could not start the login button.' : view.lead}</p>
    </section>

    <ol class="steps">
      {#each steps as step, index (step.title)}
        <li class={step.state}>
          <span class="marker">{#if step.state === 'done'}<Icon name="check" size={14} />{:else}{index + 1}{/if}</span>
          <div>
            <strong>{step.title}</strong>
            {#if index === 1 && activationFailed && step.state === 'current'}
              <p>Website access is on. You can still fill from the toolbar.</p>
            {:else if step.detail}
              <p>{step.detail}</p>
            {/if}
            {#if step.state === 'current' && index === 0 && view.connection && view.showConnectionAction}
              <div class="actions">
                {#if pairingRequired}
                  <button class="primary" type="button" disabled={opening || checking} on:click={openPairingSettings}>Open pairing settings</button>
                {:else if view.connection.action === 'install' || view.connection.action === 'update'}
                  <a class="primary" href={DESKTOP_RELEASES_URL} target="_blank" rel="noopener noreferrer">{view.connection.actionLabel}</a>
                {:else if view.connection.action === 'open-desktop'}
                  <button class="primary" type="button" disabled={opening} on:click={openDesktop}>
                    {opening ? 'Opening…' : view.connection.actionLabel}
                  </button>
                {/if}
                <button class="secondary" type="button" disabled={checking} on:click={retry}>
                  {checking ? 'Checking…' : 'Check again'}
                </button>
                {#if !pairingRequired && view.connection.action !== 'install' && view.connection.action !== 'update'}
                  <a class="quiet" href={DESKTOP_RELEASES_URL} target="_blank" rel="noopener noreferrer">Download Sesame</a>
                {/if}
              </div>
            {:else if step.state === 'current' && index === 1}
              <div class="actions">
                <button class="primary" type="button" disabled={working} on:click={enableEverywhere}>
                  {working ? 'Waiting for the browser…' : activationFailed ? 'Try again' : 'Enable on websites'}
                </button>
                <button class="quiet" type="button" on:click={finish}>Not now</button>
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ol>

    {#if view.ready}
      <p class="note">Sesame reads a new password only when you choose Save this login.</p>
      <div class="actions">
        <button class="primary" type="button" on:click={finish}>Close this tab</button>
      </div>
      <details class="shortcut">
        <summary>Keyboard shortcuts</summary>
        <Shortcuts />
      </details>
    {:else if view.showConnectionAction}
      <button class="quiet" type="button" on:click={finish}>Not now</button>
    {/if}

    {#if status}<p class="status" role="status">{status}</p>{/if}
    <p class="help"><a href={SESAME_LINKS.support} target="_blank" rel="noopener noreferrer">Get support</a> <a href={SESAME_LINKS.privacy} target="_blank" rel="noopener noreferrer">Privacy policy</a></p>
  </div>
</main>

<style>
  :global(html), :global(body) { height: 100%; }
  main {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    padding: 6vh 24px;
  }
  .card {
    box-sizing: border-box;
    width: 100%;
    max-width: 560px;
    margin: auto;
    padding: var(--space-6);
    border: 0;
    border-radius: var(--radius-2xl);
    background: var(--helper-panel);
    box-shadow: var(--shadow-raised);
  }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 26px; color: var(--text-2); font-weight: var(--weight-bold); }
  .logo { width: 30px; height: 30px; }
  h1 { margin: 0; color: var(--helper-heading); font-size: var(--type-6); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.18; }
  .lead { margin: 14px 0 0; color: var(--text-muted); font-size: var(--type-3); line-height: 1.55; }
  .steps { display: grid; gap: var(--space-4); margin: 28px 0 0; padding: 0; list-style: none; }
  .steps li { display: flex; align-items: flex-start; gap: var(--space-3); transition: opacity .2s ease; }
  .steps li.waiting .marker, .steps li.waiting strong, .steps li.waiting p { color: var(--text-muted); }
  .steps strong { color: var(--helper-heading); font-size: var(--type-3); font-weight: var(--weight-medium); }
  .steps p { margin: 1px 0 0; color: var(--text-muted); font-size: var(--type-2); line-height: 1.45; }
  .marker { display: grid; flex: none; width: 24px; height: 24px; place-items: center; border-radius: 50%; border: 1px solid var(--border-strong); color: var(--text-2); font-size: var(--type-1); font-weight: var(--weight-bold); transition: background-color .2s ease, color .2s ease; }
  .steps li.current .marker { border-color: currentColor; color: var(--accent-link); }
  .steps li.done .marker { border-color: transparent; color: var(--on-accent); background: var(--accent); }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-top: var(--space-3); }
  button, a.primary {
    display: inline-flex;
    min-height: var(--control-h-lg);
    align-items: center;
    justify-content: center;
    gap: var(--control-gap);
    border: 1px solid transparent;
    border-radius: var(--control-radius);
    padding: 0 var(--control-px-lg);
    font-family: var(--font-ui);
    font-size: var(--type-2);
    font-weight: var(--control-weight);
    cursor: pointer;
    transition: var(--control-transition);
  }
  button:active, a.primary:active { transform: var(--control-press); }
  button:disabled:active { transform: none; }
  a.primary { text-decoration: none; }
  .primary { color: var(--helper-action-text); background: var(--helper-action); box-shadow: none; }
  .primary:hover { background: var(--gold); }
  .primary:active { background: var(--gold); box-shadow: var(--button-shadow-pressed); }
  .secondary { border-color: var(--button-secondary-border); color: var(--helper-heading); background: var(--button-secondary-bg); box-shadow: var(--button-secondary-shadow); }
  .secondary:hover { background: var(--button-secondary-hover-bg); }
  button:disabled { cursor: wait; opacity: var(--control-disabled); }
  .note, .status, .shortcut { color: var(--text-muted); font-size: var(--type-2); line-height: 1.5; }
  .note { margin: 24px 0 0; }
  .quiet { margin-top: var(--space-5); border-color: transparent; padding: 0; min-height: 0; color: var(--text-muted); background: none; text-decoration: underline; }
  .actions .quiet { margin-top: 0; }
  .quiet:hover { color: var(--helper-heading); }
  a.quiet { font-size: var(--type-2); font-weight: var(--control-weight); }
  .status { margin-top: 12px; }
  .shortcut { margin-top: var(--space-4); }
  summary { cursor: pointer; }
  .help { display: flex; flex-wrap: wrap; gap: var(--space-3); margin: var(--space-5) 0 0; color: var(--text-muted); font-size: var(--type-2); }
  .help a { color: var(--accent-link); font-weight: var(--weight-medium); }
  @media (max-width: 600px) {
    main { padding: var(--space-2); }
    .card { padding: var(--space-4); }
    h1 { font-size: var(--type-5); }
  }
</style>
