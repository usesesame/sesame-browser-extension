<script lang="ts">
  import Icon from '../../shared/Icon.svelte'
  import { feedbackTone } from '../feedback-tone'

  export let text: string

  $: tone = feedbackTone(text)
</script>

{#if text}
  <div class="slide">
    <div>
      <p class="fill-feedback {tone}" role="status">
        {#if tone === 'waiting'}<span class="spinner" aria-hidden="true"></span>{:else if tone === 'trouble'}<Icon name="alert" size={18} />{:else if tone === 'done'}<Icon name="check" size={18} drawn />{/if}
        <span>{text}</span>
      </p>
    </div>
  </div>
{/if}

<style>
  .slide { display: grid; grid-template-rows: 1fr; animation: unfold var(--t-in) var(--glide) both; }
  .slide > div { min-height: 0; overflow: hidden; }
  p { display: flex; gap: var(--space-2); border-radius: var(--radius-lg); padding: .625rem .75rem; color: var(--text-2); background: var(--soft); font-size: var(--type-2); overflow-wrap: anywhere; }
  p > span:last-child { min-width: 0; }
  p > :global(svg), .spinner { margin-top: .03125rem; }
  .spinner { margin-top: .125rem; }
  p > :global(svg) { flex: none; }
  .trouble { color: var(--warn-text); background: var(--warn-bg); }
  .done { color: var(--ok-text); background: var(--ok-bg); }
  @keyframes unfold { from { grid-template-rows: 0fr; opacity: 0; } }
</style>
