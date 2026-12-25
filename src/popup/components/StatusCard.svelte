<script lang="ts">
  import Icon from '../../shared/Icon.svelte'

  export let title: string
  export let message: string
</script>

<section class="card status-warning" role="status">
  <Icon name="alert" size={20} />
  <div>
    <h2>{title}</h2>
    {#if message}<p>{message}</p>{/if}
  </div>
</section>

<style>
  .status-warning { display: flex; gap: .625rem; border-radius: 1.25rem; padding: .875rem var(--space-4); color: var(--warn-text); background: var(--warn-bg); animation: glide-in var(--t-in) var(--glide) both; }
  .status-warning > :global(svg) { flex: none; margin-top: .0625rem; }
  h2 { font-weight: var(--weight-bold); }
  p { margin-top: .125rem; font-size: var(--type-2); }
</style>
