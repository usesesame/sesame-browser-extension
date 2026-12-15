<script lang="ts">
  export let subtitle: string = ''
  export let connected = false
  export let refreshing = false
  export let onRefresh: () => void = () => {}
  export let onOpenSettings: () => void = () => {}
</script>

<header class="topbar">
  <div class="brand">
    <img class="logo" src="icons/32x32.png" alt="" />
    <div class="brand-copy">
      <h1 class="brand-name">Sesame</h1>
      {#if subtitle}
        <span class="brand-meta" class:connected role="status">{subtitle}</span>
      {/if}
    </div>
  </div>
  <div class="topbar-actions">
    <button class="icon-button" type="button" aria-label="Open Sesame settings" title="Settings" on:click={onOpenSettings}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>
    </button>
    <button class="icon-button" type="button" aria-label="Check desktop connection and page again" title="Check again" disabled={refreshing} on:click={onRefresh}>
      <svg class:spinning={refreshing} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6v5h-5"/><path d="M4 18v-5h5"/><path d="M18.7 9A7 7 0 0 0 6.2 6.2L4 8"/><path d="M5.3 15A7 7 0 0 0 17.8 17.8L20 16"/></svg>
    </button>
  </div>
</header>

<style>
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 38px;
    margin-bottom: 12px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .logo {
    display: block;
    width: 32px;
    height: 32px;
    flex: 0 0 32px;
  }
  .brand-copy { display: grid; gap: 1px; min-width: 0; }
  .brand-name { margin: 0; font-family: var(--font-display); font-size: var(--type-4); font-weight: var(--weight-regular); color: var(--helper-heading); letter-spacing: -.01em; }
  .brand-meta.connected { color: var(--ok-text); }
  .brand-meta { overflow: hidden; color: var(--text-muted); font-size: var(--type-2); text-overflow: ellipsis; white-space: nowrap; }
  .topbar-actions { display: flex; align-items: center; gap: 6px; margin-left: auto; }
  .icon-button { display: grid; width: var(--control-h-sm); height: var(--control-h-sm); place-items: center; border: 0; border-radius: var(--control-radius); padding: 0; color: var(--text-muted); background: transparent; cursor: pointer; transition: var(--control-transition); }
  .icon-button:hover { color: var(--helper-heading); background: var(--button-secondary-hover-bg); }
  .icon-button:active { transform: var(--control-press); }
  .icon-button:disabled { cursor: wait; opacity: .62; }
  .icon-button:disabled:active { transform: none; }
  .icon-button svg { width: 16px; height: 16px; }
  .icon-button svg.spinning { animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
