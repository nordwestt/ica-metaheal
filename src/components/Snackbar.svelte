<script lang="ts">
  import { pending, undo, UNDO_MS } from "../lib/fixes.svelte.ts";
</script>

<div class="wrap" role="status">
  {#if pending.current}
    {#key pending.current.id}
      <div class="snack">
        <span class="text">✓ {pending.current.label}</span>
        <button type="button" onclick={undo}>Undo <kbd>U</kbd></button>
        <span class="time" style:animation-duration="{UNDO_MS}ms" aria-hidden="true"></span>
      </div>
    {/key}
  {/if}
</div>

<style>
  .wrap { position: fixed; z-index: 20; left: 0; right: 0; bottom: calc(var(--dock) + var(--lift, 0px)); display: flex; justify-content: center; pointer-events: none; padding: 0 12px; }
  .snack { position: relative; overflow: hidden; pointer-events: auto; display: flex; align-items: center; gap: 16px; max-width: 100%; padding: 11px 12px 11px 18px; border-radius: 12px; background: var(--ica-fg); color: var(--ica-bg); box-shadow: 0 8px 30px rgb(0 0 0 / .3); animation: up .2s ease-out; }
  .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button { border: 0; background: none; color: inherit; font: inherit; font-weight: 800; cursor: pointer; padding: 4px 8px; border-radius: 6px; white-space: nowrap; }
  button:hover, button:focus-visible { background: rgb(128 128 128 / .35); outline: none; }
  .time { position: absolute; left: 0; bottom: 0; height: 3px; width: 100%; background: var(--mh); transform-origin: left; animation: run linear both; }
  @media (max-width: 820px) { :global(html[data-snack="top"]) .wrap { top: 8px; bottom: auto; } }
  @keyframes run { to { transform: scaleX(0); } }
  @keyframes up { from { transform: translateY(20px); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .snack { animation: none; } }
</style>
