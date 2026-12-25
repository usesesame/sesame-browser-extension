<script lang="ts">
  import { onMount } from 'svelte'
  import { activateInlineButton, inlineButtonRegistered, dismissOnboarding, GLOBAL_HTTPS_PATTERN } from '../permissions/inline-access'
  import { CONNECTION_RESPONSE_TIMEOUT_MS, DESKTOP_RELEASES_URL } from '../protocol/connection-presentation'
  import Shortcuts from '../shared/Shortcuts.svelte'
  import { SESAME_LINKS } from '../shared/links'
  import { desktopStateFromResponse, needsPairing, onboardingView, setupSteps, type DesktopState, type PermissionState } from './readiness'
  import Icon from '../shared/Icon.svelte'
  import Mark from '../shared/Mark.svelte'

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

<div class="hall">
  <main class="door" class:open={view.ready}>
    {#each [4, 3, 2, 1] as step (step)}<span class="step step-{step}" aria-hidden="true"></span>{/each}
    <span class="face" aria-hidden="true"></span>

    <div class="key">{#key view.ready}<Mark size={66} turning={desktop.status === 'checking'} />{/key}</div>

    <section class="intro" aria-live="polite">
      <h1 class="title">{view.headline}</h1>
      <p>{activationFailed && desktop.status === 'ready' ? 'Sesame could not start the login button.' : view.lead}</p>
    </section>

    <ol class="steps">
      {#each steps as step, index (step.title)}
        <li class={step.state}>
          <span class="marker">{#if step.state === 'done'}<Icon name="check" size={16} drawn />{:else if index === 0 && desktop.status === 'checking'}<span class="spinner"></span>{:else}{index + 1}{/if}</span>
          <div class="copy">
            <strong>{step.title}</strong>
            {#if index === 1 && activationFailed && step.state === 'current'}
              <p>Website access is on. You can still fill from the toolbar.</p>
            {:else if step.detail}
              <p>{step.detail}</p>
            {/if}
            {#if step.state === 'current' && index === 0 && view.connection && view.showConnectionAction}
              <div class="actions">
                {#if pairingRequired}
                  <button class="btn primary" type="button" disabled={opening || checking} on:click={openPairingSettings}>Open pairing settings</button>
                {:else if view.connection.action === 'install' || view.connection.action === 'update'}
                  <a class="btn primary" href={DESKTOP_RELEASES_URL} target="_blank" rel="noopener noreferrer">{view.connection.actionLabel}</a>
                {:else if view.connection.action === 'open-desktop'}
                  <button class="btn primary" type="button" disabled={opening} on:click={openDesktop}>
                    {opening ? 'Opening…' : view.connection.actionLabel}
                  </button>
                {/if}
                <button class="btn" type="button" disabled={checking} on:click={retry}>
                  {checking ? 'Checking…' : 'Check again'}
                </button>
                {#if !pairingRequired && view.connection.action !== 'install' && view.connection.action !== 'update'}
                  <a class="btn quiet" href={DESKTOP_RELEASES_URL} target="_blank" rel="noopener noreferrer">Download Sesame</a>
                {/if}
              </div>
            {:else if step.state === 'current' && index === 1}
              <div class="actions">
                <button class="btn primary" type="button" disabled={working} on:click={enableEverywhere}>
                  {working ? 'Waiting for the browser…' : activationFailed ? 'Try again' : 'Enable on websites'}
                </button>
                <button class="btn quiet" type="button" on:click={finish}>Not now</button>
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ol>

    {#if status}{#key status}<p class="status" role="status">{status}</p>{/key}{/if}

    {#if view.ready}
      <div class="finish">
        <button class="btn primary" type="button" on:click={finish}>Close this tab</button>
        <p>Sesame reads a new password only when you choose Save this login.</p>
        <details>
          <summary><Icon name="chevron" size={16} />Keyboard shortcuts</summary>
          <Shortcuts />
        </details>
      </div>
    {:else if view.showConnectionAction}
      <button class="btn quiet later" type="button" on:click={finish}>Not now</button>
    {/if}
  </main>

  <p class="help on-frame"><a href={SESAME_LINKS.support} target="_blank" rel="noopener noreferrer">Get support</a> <a href={SESAME_LINKS.privacy} target="_blank" rel="noopener noreferrer">Privacy policy</a></p>
</div>

<style>
  .hall { --arch: 15rem; display: flex; min-height: 100vh; flex-direction: column; align-items: center; overflow: hidden; padding: 4rem var(--space-4) var(--space-4); background: var(--hall); }
  .door { position: relative; width: min(100%, 30rem); margin: auto; padding: 3rem 2.75rem 2.25rem; }
  .door > :not(.step, .face) { position: relative; animation: door-in var(--t-in) var(--glide) both; }
  .step, .face { position: absolute; pointer-events: none; }
  .face { inset: 0; border-radius: var(--arch) var(--arch) 1.875rem 1.875rem; background: var(--surface); box-shadow: 0 1.125rem 2.5rem -1rem rgba(0, 0, 0, .4); animation: door-in var(--t-in) var(--glide) both; }
  .step { inset: calc(var(--out) * -1); border-radius: calc(var(--arch) + var(--out)) calc(var(--arch) + var(--out)) calc(1.875rem + var(--out)) calc(1.875rem + var(--out)); animation: step-in .8s var(--glide) both; }
  .step-1 { --out: 2.875rem; background: var(--step-1); }
  .step-2 { --out: 6.375rem; background: var(--step-2); animation-delay: .04s; }
  .step-3 { --out: 10.625rem; background: var(--step-3); animation-delay: .08s; }
  .step-4 { --out: 15.75rem; background: var(--step-4); animation-delay: .12s; }

  .key { display: grid; place-items: center; }
  .key :global(.mark) { border-radius: var(--radius-pill); }
  .key :global(svg) { animation-duration: .7s; }
  .intro { margin-top: 1.25rem; text-align: center; }
  h1 { font-size: 2.125rem; line-height: 1.14; }
  .intro p { max-width: 24rem; margin: .625rem auto 0; color: var(--text-2); text-wrap: balance; }

  .steps { display: grid; margin-top: 1.75rem; }
  .steps li { display: flex; gap: .875rem; padding: .875rem 0; }
  .steps li + li { border-top: 1px solid var(--border-soft); }
  .marker { display: grid; width: 1.625rem; height: 1.625rem; flex: none; place-items: center; border-radius: 50%; color: var(--text-2); background: var(--soft); font-size: var(--type-2); font-weight: var(--weight-bold); transition: background-color var(--t-mid) ease, color var(--t-mid) ease; }
  .current .marker { color: var(--gold-ink); background: var(--gold); }
  .done .marker { color: var(--on-accent); background: var(--accent); }
  .copy { min-width: 0; flex: 1; padding-top: .1875rem; }
  strong { font-weight: var(--weight-bold); }
  .waiting strong { color: var(--text-muted); font-weight: var(--weight-medium); }
  .copy p { margin-top: .1875rem; color: var(--text-muted); font-size: var(--type-2); line-height: 1.5; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: .875rem; }

  .status { margin-top: .5rem; border-radius: var(--radius-lg); padding: .625rem .875rem; color: var(--text-2); background: var(--soft); text-align: center; }
  .finish { display: grid; gap: .875rem; margin-top: .75rem; }
  .finish .btn { min-height: 3.125rem; border-radius: .875rem; font-size: 1rem; }
  .finish p { color: var(--text-muted); font-size: var(--type-2); text-align: center; text-wrap: balance; }
  .finish summary { margin: 0 auto; }
  .later { display: flex; margin: .5rem auto 0; }

  .help { position: relative; display: flex; gap: var(--space-5); padding: 2.5rem 0 .5rem; font-size: var(--type-2); }
  .help a { border-radius: .25rem; color: var(--stage-ink); text-decoration: none; }
  .help a:hover { text-decoration: underline; text-underline-offset: .1875rem; }

  @keyframes door-in { from { transform: translateY(1.25rem); } }
  @keyframes step-in { from { transform: scale(.94); } }

  @media (max-width: 600px) {
    .hall { --arch: 9rem; padding: 2.5rem .75rem .75rem; }
    .door { padding: 2.25rem 1.25rem 1.5rem; }
    h1 { font-size: 1.75rem; }
    .step-1 { --out: 1.5rem; }
    .step-2 { --out: 3.5rem; }
    .step-3 { --out: 6rem; }
    .step-4 { --out: 9rem; }
  }
</style>
