<script lang="ts">
  import type { YearStat } from "../lib/heal.ts";
  import { plural } from "../lib/app.svelte.ts";

  let { years, onpick }: { years: YearStat[]; onpick: (year: number) => void } = $props();
  const max = $derived(Math.max(1, ...years.map((y) => y.total)));
  let hover = $state<YearStat | null>(null);
  const todo = (y: YearStat) => y.total - y.healthy;
  // Label roughly eight years at most, always including the last one.
  const every = $derived(Math.max(1, Math.ceil(years.length / 8)));
</script>

<section class="ica-card">
  <div class="head">
    <h2>By year</h2>
    <span class="key"><i class="ok"></i>complete</span><span class="key"><i></i>something missing</span>
    <span class="grow"></span>
    <span class="read" aria-live="polite">{#if hover}<b>{hover.year}</b> · {todo(hover) ? `${plural(todo(hover), "photo")} of ${hover.total.toLocaleString()} to look at` : `all ${hover.total.toLocaleString()} complete`}{:else}<span class="ica-muted">Pick a year to work on it</span>{/if}</span>
  </div>
  <div class="bars">
    {#each years as y, i (y.year)}
      <button type="button" class="col" aria-label="{y.year}: {todo(y)} of {y.total} photos to look at" onclick={() => onpick(y.year)}
        onpointerenter={() => (hover = y)} onpointerleave={() => (hover = null)} onfocus={() => (hover = y)} onblur={() => (hover = null)}>
        <span class="plot">
          <span class="bar" style:height="{Math.max(3, (y.total / max) * 100)}%">
            {#if todo(y)}<span class="todo" style:flex-grow={todo(y)}></span>{/if}
            {#if y.healthy}<span class="done" style:flex-grow={y.healthy}></span>{/if}
          </span>
        </span>
        <span class="label">{(years.length - 1 - i) % every === 0 ? y.year : ""}</span>
      </button>
    {/each}
  </div>
</section>

<style>
  .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; margin-bottom: 14px; }
  h2 { font-size: 1.05rem; margin: 0; }
  .key { font-size: .82rem; color: var(--ica-muted); display: inline-flex; align-items: center; gap: 6px; }
  .key i { width: 10px; height: 10px; border-radius: 3px; background: var(--mh-track); }
  .key i.ok { background: var(--mh); }
  .read { font-size: .88rem; }
  .bars { display: flex; gap: 2px; border-bottom: 1px solid var(--ica-border); margin-bottom: 20px; }
  .col { flex: 1; min-width: 0; padding: 0; border: 0; background: none; cursor: pointer; color: inherit; font: inherit; position: relative; }
  .plot { display: flex; align-items: flex-end; justify-content: center; height: 110px; }
  .bar { display: flex; flex-direction: column; gap: 2px; width: min(24px, 80%); border-radius: 4px 4px 0 0; overflow: hidden; }
  .bar span { flex-basis: 0; min-height: 2px; }
  .todo { background: var(--mh-track); }
  .done { background: var(--mh); }
  .col:hover .bar, .col:focus-visible .bar { filter: brightness(1.15); }
  .col:focus-visible { outline: 2px solid var(--mh); border-radius: 4px; }
  .label { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); font-size: .74rem; color: var(--ica-muted); padding-top: 4px; }
</style>
