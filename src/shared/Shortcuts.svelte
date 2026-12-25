<script lang="ts">
  const shortcuts = [
    { action: 'Fill a login', key: 'Alt+Shift+L', mac: 'Command+Shift+L' },
    { action: 'Fill an identity', key: 'Alt+Shift+F', mac: 'Command+Shift+I' },
  ]
</script>

<div class="shortcuts">
  {#each shortcuts as shortcut (shortcut.action)}
    <div>
      <strong>{shortcut.action}</strong>
      <span><kbd>{shortcut.key}</kbd> on Windows and Linux</span>
      <span><kbd>{shortcut.mac}</kbd> on Mac</span>
    </div>
  {/each}
</div>

<style>
  .shortcuts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    gap: var(--space-4);
    padding-block: var(--space-3);
    color: var(--text-muted);
    font-size: var(--type-2);
  }
  .shortcuts > div { display: grid; gap: .375rem; }
  strong { color: var(--text); font-size: var(--type-3); font-weight: var(--weight-medium); }
  kbd { display: inline-block; margin-right: .125rem; border-radius: var(--radius-sm); padding: .125rem .4375rem; color: var(--text); background: var(--soft); font: var(--weight-medium) var(--type-1)/1.5 var(--font-code); }
</style>
