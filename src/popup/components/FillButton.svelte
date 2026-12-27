<script lang="ts">
  import Icon from '../../shared/Icon.svelte'

  export let disabled: boolean = false
  export let loading: boolean = false
  export let onClick: () => void
  export let label: string = 'Fill login'
  export let loadingLabel: string = 'Filling…'
  export let secondary: boolean = false
  export let done: string = ''
  export let doneShort: string = ''
</script>

<div class="action">
  <button class="btn" class:primary={!secondary} class:busy={loading} on:click={onClick} disabled={disabled || loading}>
    {#if loading}<span class="spinner" aria-hidden="true"></span>{/if}
    <span aria-live="polite">{loading ? loadingLabel : label}</span>
  </button>
  {#if done && !loading}
    <p class="fill-feedback done" role="status"><Icon name="check" size={18} drawn />{#if !doneShort}{done}{:else}<span aria-hidden="true">{doneShort}</span><span class="spoken">{done}</span>{/if}</p>
  {/if}
</div>

<style>
  .action { position: relative; display: grid; min-width: 0; }
  .btn { min-height: var(--control-lg); }
  .btn.primary.busy:is(:disabled, :disabled:hover) { color: var(--gold-ink); background-color: var(--gold); }
  .done { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: var(--space-2); border-radius: var(--radius-key); color: var(--on-accent); background: var(--accent); font-weight: var(--weight-bold); pointer-events: none; animation: filled-in var(--t-in) var(--glide) both, step-aside var(--t-mid) ease 2.4s forwards; }
  @media (prefers-reduced-motion: reduce) { .done { animation-delay: 0s, 2.4s !important; } }
  .spoken { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @keyframes filled-in { from { clip-path: inset(0 50% round .6875rem); } to { clip-path: inset(0 0 round .6875rem); } }
  @keyframes step-aside { to { opacity: 0; } }
</style>
