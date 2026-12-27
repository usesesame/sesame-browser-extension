<script lang="ts">
  export let diagnostic: Record<string, unknown> | undefined
  import { SANDBOXED_BROWSER_NOTE } from '../../protocol/connection-presentation'
  import Icon from '../../shared/Icon.svelte'
  import type { PageDiagnostic } from '../states/store'
  import { formatCheckTime, safeDiagnosticText } from '../../protocol/diagnostics'

  export let pageDiagnostic: PageDiagnostic | undefined

  let copied = false

  async function copy() {
    if (!diagnostic) return
    const text = safeDiagnosticText(diagnostic, {
      pageResult: pageDiagnostic?.code ?? 'not-checked',
      usernameField: pageDiagnostic?.hasUsernameField ?? false,
      passwordField: pageDiagnostic?.hasPasswordField ?? false,
      surfaceKind: pageDiagnostic?.surfaceKind ?? 'unknown',
    })
    try {
      await navigator.clipboard.writeText(text)
      copied = true
      setTimeout(() => (copied = false), 1200)
    } catch { /* ignore */ }
  }
</script>

{#if diagnostic}
  <details class="diagnostics">
    <summary>
      <Icon name="chevron" size={16} />
      Connection details
    </summary>
    {#if diagnostic.code === 'host-not-found'}<p>{SANDBOXED_BROWSER_NOTE}</p>{/if}
    <dl>
      <dt>Result</dt><dd>{String(diagnostic.code ?? 'unknown')}</dd>
      <dt>Last check</dt><dd>{formatCheckTime(diagnostic.checkedAt)}</dd>
      <dt>Response</dt><dd>{typeof diagnostic.latencyMs === 'number' ? `${diagnostic.latencyMs} ms` : 'No response'}</dd>
      <dt>Version</dt><dd>{chrome.runtime.getManifest().version}</dd>
      <dt>Protocol</dt><dd>{String(diagnostic.protocolVersion ?? 'unknown')}</dd>
      <dt>Page</dt><dd>{pageDiagnostic?.code ?? 'not-checked'}</dd>
    </dl>
    <button class="btn small" on:click={copy}>{copied ? 'Copied safely' : 'Copy safe diagnostic'}</button>
  </details>
{/if}

<style>
  .diagnostics { margin-top: -.5rem; padding: 0 var(--space-4); color: var(--text-muted); font-size: var(--type-2); }
  .diagnostics summary { font-size: var(--type-3); }
  p { padding-top: .25rem; }
  dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: .25rem .875rem; margin: var(--space-2) 0 .625rem; }
  dt { color: var(--text-muted); }
  dd { overflow: hidden; color: var(--text); text-overflow: ellipsis; white-space: nowrap; }
</style>
