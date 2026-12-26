<script lang="ts" module>
  import type { Place as HealPlace } from "../lib/heal.ts";
  /** Places picked by hand, newest first, kept between visits. */
  let recent = $state.raw<HealPlace[]>([]);
  let loaded = false;
</script>

<script lang="ts">
  import type { Place } from "@immich-community-apps/sdk";
  import { onMount } from "svelte";
  import { ctx } from "../lib/app.svelte.ts";
  import { describeError } from "../lib/errors.ts";

  let { nearby = [], focus = true, onpick }: { nearby?: HealPlace[]; focus?: boolean; onpick: (p: HealPlace) => void } = $props();
  let query = $state("");
  let results = $state.raw<Place[]>([]);
  let status = $state<"idle" | "searching" | "done" | "error">("idle");
  let message = $state("");
  let input: HTMLInputElement;

  onMount(() => {
    if (focus && matchMedia("(hover: hover)").matches) input.focus();
    if (!loaded) { loaded = true; void ctx().storage.get<HealPlace[]>("recentPlaces").then((r) => { if (r) recent = r; }).catch(() => undefined); }
  });

  let seq = 0;
  $effect(() => {
    const q = query.trim();
    const mine = ++seq;
    if (q.length < 2) { results = []; status = "idle"; return; }
    status = "searching";
    const timer = setTimeout(async () => {
      try {
        const r = await ctx().immich.search.places(q);
        if (mine === seq) { results = r.slice(0, 8); status = "done"; }
      } catch (e) {
        if (mine === seq) { status = "error"; message = describeError(e); }
      }
    }, 250);
    return () => clearTimeout(timer);
  });

  const region = (p: Place) => [p.admin2name, p.admin1name].filter((x) => x && x !== p.name).join(", ");
  function pick(p: HealPlace) {
    recent = [p, ...recent.filter((r) => r.label !== p.label)].slice(0, 6);
    void ctx().storage.set("recentPlaces", recent).catch(() => undefined);
    onpick(p);
  }
  const fromResult = (p: Place): HealPlace => ({ lat: p.latitude, lng: p.longitude, label: [p.name, p.admin1name !== p.name && p.admin1name].filter(Boolean).join(", ") });
  const chips = $derived([...nearby, ...recent.filter((r) => !nearby.some((n) => n.label === r.label))].slice(0, 7));
</script>

<div class="picker">
  <input class="ica-input" type="search" placeholder="Search for a town or city" aria-label="Search for a place" bind:this={input} bind:value={query}
    onkeydown={(e) => { if (e.key === "Enter" && results[0]) { e.preventDefault(); e.stopPropagation(); pick(fromResult(results[0])); } }} />
  {#if status === "idle" && chips.length}
    <div class="chips">{#each chips as p (p.label)}<button type="button" class="chip" onclick={() => pick(p)}>{p.label}</button>{/each}</div>
  {:else if status === "error"}<p class="note">{message}</p>
  {:else if status === "done" && !results.length}<p class="note">No place called “{query}”. Try the nearest town.</p>
  {:else if results.length}
    <ul>{#each results as p, i (i)}<li><button type="button" onclick={() => pick(fromResult(p))}><b>{p.name}</b> <span class="ica-muted">{region(p)}</span></button></li>{/each}</ul>
  {/if}
</div>

<style>
  .picker { display: grid; gap: 10px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { padding: 5px 13px; border-radius: 999px; border: 1px solid var(--ica-border); background: var(--ica-surface); color: var(--ica-fg); font: inherit; font-size: .88rem; cursor: pointer; }
  .chip:hover, .chip:focus-visible { border-color: var(--mh); outline: none; }
  ul { list-style: none; margin: 0; padding: 4px; border: 1px solid var(--ica-border); border-radius: 12px; background: var(--ica-bg); max-height: 260px; overflow: auto; }
  li button { width: 100%; text-align: left; padding: 8px 10px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; cursor: pointer; }
  li button:hover, li button:focus-visible { background: var(--mh-soft); outline: none; }
  .note { margin: 0; color: var(--ica-muted); }
</style>
