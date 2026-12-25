<script lang="ts">
  export let size = 32
  export let turning = false
</script>

<span class="mark" class:turning style:--size="{size}px" aria-hidden="true">
  <svg viewBox="0 0 512 512"><path d="M256 119C302 119 339 156 339 202C339 233 322 260 296 274L327 367C330 378 323 387 312 387H200C189 387 182 378 185 367L216 274C190 260 173 233 173 202C173 156 210 119 256 119Z" fill="currentColor" /></svg>
</span>

<style>
  .mark { --size: 2rem; display: grid; width: var(--size); height: var(--size); flex: none; place-items: center; border-radius: 27%; color: var(--gold-ink); background: var(--gold); }
  svg { width: 100%; height: 100%; animation: key-turn .5s var(--ease-out) both; }
  .turning svg { animation: seek 1.1s var(--ease-out) infinite alternate; }
  @keyframes seek { from { transform: rotate(-24deg); } to { transform: rotate(24deg); } }
</style>
