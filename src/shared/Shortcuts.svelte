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
  .shortcuts > div { display: grid; gap: var(--space-2); }
  strong { color: var(--helper-heading); font-weight: var(--weight-medium); }
  kbd { display: inline-block; border-radius: var(--radius-sm); padding: 2px 6px; background: var(--helper-field); color: var(--text-2); font: var(--weight-medium) var(--type-1) var(--font-code); }
</style>
