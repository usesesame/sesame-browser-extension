<script lang="ts">
  export let checked = false
  export let disabled = false
  export let label: string
  export let onToggle: () => void
</script>

<button class="switch" class:on={checked} type="button" role="switch" aria-checked={checked} aria-label={label} {disabled} on:click={onToggle}>
  <span class="knob"></span>
</button>

<style>
  .switch { display: inline-flex; width: 2.75rem; height: 1.625rem; flex: none; align-items: center; border: 0; border-radius: var(--radius-pill); padding: .1875rem; background: var(--switch-off); cursor: pointer; transition: background-color var(--t-mid) ease, opacity var(--t-mid) ease; }
  .switch.on { background-color: var(--switch-on); }
  .switch:disabled { opacity: .45; cursor: progress; transition-delay: 0s, .3s; }
  .knob { width: 1.25rem; height: 1.25rem; border-radius: var(--radius-pill); background: #fff; box-shadow: var(--shadow-knob); transition: transform var(--t-mid) var(--ease-out), width var(--t-fast) var(--ease-out); }
  .on .knob { transform: translateX(1.125rem); }
  .switch:active:not(:disabled) .knob { width: 1.5rem; }
  .switch.on:active:not(:disabled) .knob { transform: translateX(.875rem); }
</style>
