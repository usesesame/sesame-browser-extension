<script lang="ts">
  import Icon from '../../shared/Icon.svelte'
  import Mark from '../../shared/Mark.svelte'

  export let subtitle: string = ''
  export let connected = false
  export let refreshing = false
  export let onRefresh: () => void = () => {}
  export let onOpenSettings: () => void = () => {}
</script>

<header class="on-frame">
  <Mark size={34} turning={refreshing} />
  <div class="names">
    <h1>Sesame</h1>
    {#if subtitle}
      <span class="state" class:connected role="status">{subtitle}</span>
    {/if}
  </div>
  <button class="tool" type="button" aria-label="Open Sesame settings" title="Settings" on:click={onOpenSettings}><Icon name="settings" size={18} /></button>
  <button class="tool" class:refreshing type="button" aria-label="Check desktop connection and page again" title="Check again" disabled={refreshing} on:click={onRefresh}><Icon name="refresh" size={18} /></button>
</header>

<style>
  header { display: flex; align-items: center; gap: .125rem; padding: var(--space-3) .625rem .625rem .875rem; color: var(--frame-ink); }
  .names { display: grid; min-width: 0; flex: 1; margin-left: .625rem; line-height: 1.25; }
  h1 { font-size: var(--type-4); font-weight: var(--weight-bold); }
  .state { display: flex; align-items: center; gap: .375rem; color: var(--frame-ink-2); font-size: var(--type-2); white-space: nowrap; }
  .state::before { width: .4375rem; height: .4375rem; border-radius: 50%; background: var(--frame-ink-2); content: ''; transition: background-color var(--t-mid) ease; }
  .state.connected::before { background: #7fd0a3; }
  .tool { display: grid; width: 2.125rem; height: 2.125rem; flex: none; place-items: center; border: 0; border-radius: var(--radius-md); padding: 0; color: var(--frame-ink-2); background: transparent; cursor: pointer; transition: background-color var(--t-fast) ease, color var(--t-fast) ease, transform var(--t-mid) var(--ease-out); }
  .tool:hover { color: var(--frame-ink); background-color: var(--frame-hover); }
  .tool:active { transform: scale(.94); transition-duration: var(--t-press); }
  .tool:disabled { cursor: progress; }
  .refreshing :global(svg) { animation: spin .9s linear infinite; }
</style>
