<script lang="ts">
  import { KEYHOLE, LOGO_GOLD } from './keyhole'

  export let size = 32
</script>

<span class="mark" style:--size="{size}px" style:background={LOGO_GOLD} aria-hidden="true">
  <svg viewBox="42 42 428 428">
    <rect class="rim" x="52.5" y="52.5" width="407" height="407" rx="109.5" />
    {#each KEYHOLE as [ink, outline] (ink)}<path fill={ink} d={outline} />{/each}
  </svg>
</span>

<style>
  .mark { --size: 2rem; display: block; width: var(--size); height: var(--size); flex: none; border-radius: 28%; }
  svg { display: block; width: 100%; height: 100%; }
  .rim { fill: none; stroke: #f8e2a0; stroke-opacity: .38; stroke-width: 5; }
</style>
