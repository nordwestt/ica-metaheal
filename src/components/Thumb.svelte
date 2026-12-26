<script lang="ts">
  import { ctx } from "../lib/app.svelte.ts";

  let { id, alt = "", size = "thumbnail", video = false, fit = "cover", clear = false }: { id: string; alt?: string; size?: "thumbnail" | "preview"; video?: boolean; fit?: "cover" | "contain"; clear?: boolean } = $props();
  let failed = $state(false);
</script>

<span class={["thumb", { clear }]}>
  {#if failed}<span class="ph" aria-hidden="true">🖼️</span>
  {:else}<img src={ctx().immich.assets.thumbnailUrl(id, size)} {alt} style:object-fit={fit} draggable="false" loading="lazy" decoding="async" onerror={() => (failed = true)} />{/if}
  {#if video}<span class="play" title="Video">▶</span>{/if}
</span>

<style>
  .thumb { position: relative; display: block; width: 100%; height: 100%; background: var(--ica-surface); overflow: hidden; }
  .clear { background: none; }
  img { width: 100%; height: 100%; display: block; }
  .ph { display: grid; place-items: center; height: 100%; opacity: .5; }
  .play { position: absolute; right: 6px; top: 6px; padding: 1px 7px; border-radius: 999px; background: rgb(0 0 0 / .6); color: #fff; font-size: .7rem; }
</style>
