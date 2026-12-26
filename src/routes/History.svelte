<script lang="ts">
  import { onMount } from "svelte";
  import PlacePicker from "../components/PlacePicker.svelte";
  import Thumb from "../components/Thumb.svelte";
  import { ctx, navigate } from "../lib/app.svelte.ts";
  import { describeError } from "../lib/errors.ts";
  import { history, revert, save, type HistoryEntry } from "../lib/fixes.svelte.ts";
  import type { Item, Place } from "../lib/heal.ts";
  import { library, photoById } from "../lib/library.svelte.ts";

  let entries = $state.raw<HistoryEntry[] | null>(null);
  let error = $state<string | null>(null);
  let working = $state<string | null>(null);
  let changing = $state<string | null>(null);

  const load = () => history().then((h) => { entries = h; }, (e) => { error = describeError(e); });
  onMount(() => { ctx().ui.setTitle("History"); void load(); return () => ctx().ui.setTitle(null); });

  async function putBack(e: HistoryEntry) {
    working = e.key;
    try {
      await revert(e);
      ctx().ui.toast(e.kind === "date" ? "The old dates are back" : "Caption removed", { type: "success" });
    } catch (err) { ctx().ui.toast(describeError(err), { type: "error" }); }
    working = null;
    void load();
  }
  async function change(e: HistoryEntry, place: Place) {
    changing = null;
    working = e.key;
    try {
      const items = e.ids.map((id) => photoById(id)).filter((p) => !!p).map((photo): Item => ({ photo, place }));
      if (!items.length) throw new Error("These photos aren't in your timeline any more.");
      await save("location", items);
      await ctx().storage.delete(e.key);
      ctx().ui.toast(`Moved to ${place.label}`, { type: "success" });
    } catch (err) { ctx().ui.toast(describeError(err), { type: "error" }); }
    working = null;
    void load();
  }
</script>

<div class="ica-page mh">
  <button class="link" type="button" onclick={() => navigate("/")}>← Checkup</button>
  <h1>History</h1>
  {#if error}<div class="ica-error">{error}</div>
  {:else if !entries}<div class="ica-spinner"></div>
  {:else if !entries.length}<div class="ica-empty">Everything you heal shows up here, so you can change your mind.</div>
  {:else}
    <ul>
      {#each entries as e (e.key)}
        <li>
          <div class="row">
            <span class="t"><Thumb id={e.ids[0]!} /></span>
            <span class="text"><b>{e.kind === "location" ? "📍" : e.kind === "date" ? "🗓️" : "💬"} {e.label}</b><br /><span class="ica-muted">{new Date(e.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span></span>
            {#if e.kind === "location"}
              <button class="ica-btn" type="button" disabled={!!working || !library.done} title="Immich can't remove a place, only change it" onclick={() => (changing = changing === e.key ? null : e.key)}>Change place</button>
            {:else}
              <button class="ica-btn" type="button" disabled={!!working} onclick={() => putBack(e)}>{working === e.key ? "…" : e.kind === "date" ? "Put back" : "Remove"}</button>
            {/if}
          </div>
          {#if changing === e.key}<div class="pick"><PlacePicker onpick={(p) => change(e, p)} /></div>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  h1 { margin: 10px 0 14px; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  li { border: 1px solid var(--ica-border); border-radius: 14px; background: var(--ica-surface); }
  .row { display: flex; align-items: center; gap: 14px; padding: 10px 14px; }
  .t { width: 54px; height: 54px; border-radius: 8px; overflow: hidden; flex: none; }
  .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .pick { padding: 0 14px 14px; }
</style>
