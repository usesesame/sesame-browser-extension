<script lang="ts">
  export let title: string
  export let message: string
</script>

<section class="card status-warning" role="status">
  <h2>{title}</h2>
  {#if message}<p>{message}</p>{/if}
</section>

<style>
  .card {
    border-radius: var(--radius-lg);
    padding: var(--space-3);
    margin-bottom: var(--space-3);
    background: var(--warn-bg);
  }
  h2 { margin: 0; font-size: var(--type-3); font-weight: var(--weight-bold); }
  p { margin: var(--space-1) 0 0; font-size: var(--type-2); }
  .status-warning h2, .status-warning p { color: var(--warn-text); }
</style>
