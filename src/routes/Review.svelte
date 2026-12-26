<script lang="ts">
  import { onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import Thumb from "../components/Thumb.svelte";
  import Viewer from "../components/Viewer.svelte";
  import { ctx, formatSpan, navigate, plural, settings } from "../lib/app.svelte.ts";
  import { confetti } from "../lib/confetti.ts";
  import { describeError } from "../lib/errors.ts";
  import { flush, heal, save, undo } from "../lib/fixes.svelte.ts";
  import { certain } from "../lib/deck.ts";
  import type { Group, Item } from "../lib/heal.ts";
  import { analysis, library } from "../lib/library.svelte.ts";

  const find = () => certain(analysis());
  let groups = $state.raw<Group[]>([]);
  /** Unticked photos, as "kind:id": one photo can need both a date and a place. */
  const off = new SvelteSet<string>();
  const open = new SvelteSet<string>();
  let viewing = $state.raw<{ group: Group; start: number } | null>(null);
  let progress = $state<{ done: number; total: number } | null>(null);
  let shown = $state(12);

  // Follow the scan until it finishes, then hold still.
  let settled = false;
  $effect(() => {
    const g = find();
    if (settled || progress) return;
    groups = g;
    settled = library.done;
  });
  onMount(() => {
    ctx().ui.setTitle("Pretty sure");
    // The Undo bar goes above the bar at the bottom of this page, not over it.
    document.documentElement.style.setProperty("--lift", "82px");
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "u" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !viewing) undo();
    };
    addEventListener("keydown", onKey);
    return () => { ctx().ui.setTitle(null); document.documentElement.style.removeProperty("--lift"); removeEventListener("keydown", onKey); };
  });

  const included = (g: Group, id: string) => !off.has(`${g.kind}:${id}`);
  const chosen = (g: Group) => g.items.filter((i) => included(g, i.photo.id));
  function toggle(g: Group, id: string) { const k = `${g.kind}:${id}`; if (!off.delete(k)) off.add(k); }
  function toggleGroup(g: Group) {
    const none = !chosen(g).length;
    for (const i of g.items) { if (none) off.delete(`${g.kind}:${i.photo.id}`); else off.add(`${g.kind}:${i.photo.id}`); }
  }
  const picked = $derived(groups.map((g) => ({ ...g, items: chosen(g) })).filter((g) => g.items.length));
  const count = $derived(picked.reduce((n, g) => n + g.items.length, 0));
  const answer = (g: Group) => (g.kind === "location" ? g.items[0]!.place!.label : formatSpan(g.items.map((i) => i.ts!)));

  let list = $state<HTMLElement>();
  /** Heals the ticked photos of one group. Unticked ones stay in the queue for the one-by-one cards. */
  async function healOne(e: MouseEvent, g: Group) {
    // The next group slides up under the pointer, so the second click of a double click would heal that one too.
    if (e.detail > 1) return;
    const at = groups.indexOf(g);
    const items = chosen(g);
    if (at < 0 || !items.length) return;
    const back = (items: Item[]) => {
      if (!items.length || groups.some((o) => o.id === g.id)) return;
      groups = [...groups.slice(0, at), { ...g, items }, ...groups.slice(at)];
    };
    groups = groups.filter((o) => o !== g);
    heal(g.kind, items, () => back(g.items), back);
    if (!groups.length && library.done && settings().confetti) confetti(["#0b7d63", "#4fc9a8", "#2563c9", "#ffc857"]);
    await tick();
    const buttons = list?.querySelectorAll<HTMLElement>(".one");
    buttons?.[Math.min(at, buttons.length - 1)]?.focus({ preventScroll: true });
  }

  async function healAll() {
    const c = ctx();
    const places = picked.some((g) => g.kind === "location");
    const ok = await c.ui.confirm({
      title: `Heal ${plural(count, "photo")}?`,
      message: places ? "Immich can change a place later, but never remove it again. Dates can be put back from History." : "You can put the dates back from History.",
      confirmText: "Heal them all",
    });
    if (!ok) return;
    flush();
    const work = [...picked];
    progress = { done: 0, total: count };
    let failed: unknown;
    const finished = new Set<string>();
    for (const g of work) {
      try { await save(g.kind, g.items); } catch (e) { failed = e; break; }
      finished.add(g.id);
      progress.done += g.items.length;
    }
    const n = progress.done;
    groups = groups.filter((g) => !finished.has(g.id));
    progress = null;
    if (failed) return c.ui.toast(`Stopped after ${plural(n, "photo")}: ${describeError(failed)}`, { type: "error" });
    if (settings().confetti) confetti(["#0b7d63", "#4fc9a8", "#2563c9", "#ffc857"]);
    c.ui.toast(`${plural(n, "photo")} healed`, { type: "success" });
    navigate("/");
  }
</script>

<div class="ica-page mh">
  <button class="link" type="button" onclick={() => navigate("/")}>← Checkup</button>
  <h1>Pretty sure about these</h1>
  <p class="ica-muted">Tap a photo to see it large. Untick anything that looks off, and it stays in your queue. <button class="link" type="button" onclick={() => navigate("/round")}>Rather go card by card?</button></p>

  {#if groups.length}
    <ul bind:this={list}>
      {#each groups.slice(0, shown) as g (g.id)}
        {const n = $derived(chosen(g).length)}
        <li class={{ off: !n }}>
          <div class="row">
            <input type="checkbox" id="g-{g.id}" checked={n > 0} indeterminate={n > 0 && n < g.items.length} disabled={!!progress} onchange={() => toggleGroup(g)} />
            {#if !open.has(g.id)}
              <div class="thumbs">
                {#each g.items.slice(0, 4) as i, at (i.photo.id)}<button type="button" class={["see", { out: !included(g, i.photo.id) }]} aria-label="Look at {i.photo.name}" onclick={() => (viewing = { group: g, start: at })}><Thumb id={i.photo.id} video={i.photo.video} /></button>{/each}
                {#if g.items.length > 1}<button type="button" class={["n", { few: g.items.length <= 4 }]} aria-label="Show all {g.items.length} photos" onclick={() => open.add(g.id)}><span class="wide">+{g.items.length - 4}</span><span class="narrow">+{g.items.length - 1}</span></button>{/if}
              </div>
            {/if}
            <label class="text" for="g-{g.id}"><b>{g.kind === "location" ? "📍" : "🗓️"} {answer(g)}</b><br /><span class="ica-muted">{g.reason} {g.kind === "location" ? formatSpan(g.items.map((i) => i.photo.ts)) : `Was ${formatSpan(g.items.map((i) => i.photo.ts))}.`}{#if n && n < g.items.length}{" "}<strong>{n} of {g.items.length} ticked.</strong>{/if}</span></label>
            {#if open.has(g.id)}<button type="button" class="link" onclick={() => open.delete(g.id)}>Show less</button>{/if}
            <button type="button" class="ica-btn one" disabled={!n || !!progress} aria-label="Heal {plural(n, 'photo')}: {answer(g)}" onclick={(e) => healOne(e, g)}>✚ Heal {n}</button>
          </div>
          {#if open.has(g.id)}
            <div class="all">
              {#each g.items as i, at (i.photo.id)}
                <div class={["cell", { out: !included(g, i.photo.id) }]}>
                  <button type="button" class="see" aria-label="Look at {i.photo.name}" onclick={() => (viewing = { group: g, start: at })}><Thumb id={i.photo.id} video={i.photo.video} /></button>
                  <input type="checkbox" checked={included(g, i.photo.id)} disabled={!!progress} aria-label="Include {i.photo.name}" onchange={() => toggle(g, i.photo.id)} />
                </div>
              {/each}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if groups.length > shown}<button class="ica-btn" type="button" onclick={() => (shown += 25)}>Show more ({groups.length - shown})</button>{/if}
    <div class="bar">
      <button class="ica-btn heal" type="button" disabled={!count || !!progress} onclick={healAll}>{progress ? `Healing ${progress.done} of ${progress.total}…` : `✚ Heal all ${plural(count, "photo")}`}</button>
      <span class="ica-muted">{plural(groups.length, "group")} left{groups.length > shown ? ", some not shown yet" : ""}</span>
    </div>
  {:else}
    <div class="ica-empty">{library.scanning ? "Still looking…" : "Nothing left here. The rest needs your eye."}</div>
  {/if}
</div>

{#if viewing}
  {const g = $derived(viewing.group)}
  <Viewer group={g} answer={answer(g)} start={viewing.start} included={(id) => included(g, id)} ontoggle={(id) => toggle(g, id)} onclose={() => (viewing = null)} />
{/if}

<style>
  h1 { margin: 10px 0 2px; }
  p { margin: 0 0 16px; }
  ul { list-style: none; margin: 0 0 16px; padding: 0; display: grid; gap: 8px; }
  li { border: 1px solid var(--ica-border); border-radius: 14px; background: var(--ica-surface); }
  li.off { opacity: .55; }
  .row { display: flex; align-items: center; gap: 14px; padding: 10px 14px; }
  input { width: 20px; height: 20px; flex: none; accent-color: var(--mh); }
  .thumbs { display: flex; gap: 4px; flex: none; }
  .thumbs button { width: 54px; height: 54px; }
  .see { display: block; padding: 0; border: 0; border-radius: 8px; overflow: hidden; background: none; cursor: zoom-in; }
  .see:hover { filter: brightness(1.1); }
  .see:focus-visible, .n:focus-visible { outline: 3px solid var(--mh); outline-offset: 2px; }
  .n { padding: 0; border: 0; border-radius: 8px; font: inherit; font-weight: 700; color: inherit; background: var(--mh-soft); cursor: pointer; }
  .n:hover { box-shadow: inset 0 0 0 2px var(--mh); }
  .n.few, .narrow { display: none; }
  .out .see, .see.out { opacity: .35; filter: grayscale(1); }
  .text { flex: 1; min-width: 0; font-size: .92rem; cursor: pointer; }
  .row .link, .one { flex: none; }
  .one:not(:disabled) { color: var(--mh); border-color: var(--mh); }
  .one:not(:disabled):hover { background: var(--mh); color: var(--mh-fg); }
  .all { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; padding: 2px 14px 14px; }
  .cell { position: relative; }
  .cell .see { width: 100%; aspect-ratio: 1; }
  .cell input { position: absolute; top: 6px; left: 6px; margin: 0; cursor: pointer; }
  .bar { position: sticky; bottom: var(--dock); display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 16px; background: var(--ica-bg); border: 1px solid var(--ica-border); box-shadow: 0 6px 24px rgb(0 0 0 / .15); }
  @media (max-width: 620px) { .row { flex-wrap: wrap; } .text { flex-basis: 120px; } .one { flex: 1 1 100%; justify-content: center; } .thumbs .see:nth-child(n + 2), .wide { display: none; } .n.few { display: block; } .narrow { display: inline; } }
</style>
