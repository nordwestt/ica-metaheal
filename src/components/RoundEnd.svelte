<script lang="ts">
  import { onMount } from "svelte";
  import { navigate, plural } from "../lib/app.svelte.ts";
  import { ROUND } from "../lib/deck.ts";
  import Thumb from "./Thumb.svelte";

  let { healed, cards, skipped, photos, labels, before, now, years, left, onmore, others }: {
    healed: number; cards: number; skipped: number; photos: string[]; labels: string[];
    /** Health in percent when the round started, and now. */
    before: number; now: number;
    /** Years that became complete in this round. */
    years: number[];
    left: number; onmore: () => void; others: { title: string; path: string }[];
  } = $props();

  // Ignore keys for a moment, so someone in a flow doesn't rush past this.
  let armed = false;
  onMount(() => {
    const t = setTimeout(() => (armed = true), 700);
    const onKey = (e: KeyboardEvent) => {
      if (!armed || !left || e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === "BUTTON") return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onmore(); }
    };
    addEventListener("keydown", onKey);
    return () => { clearTimeout(t); removeEventListener("keydown", onKey); };
  });
  const pct = (x: number) => (Math.floor(x * 10) / 10).toLocaleString(undefined, { minimumFractionDigits: 1 });
  const rounds = $derived(Math.ceil(left / ROUND));
</script>

<div class="end">
  {#if photos.length}
    <div class="fan" aria-hidden="true">{#each photos.slice(0, 5) as id, i (id)}<span style:rotate="{(i - (Math.min(photos.length, 5) - 1) / 2) * 7}deg" style:animation-delay="{i * 60}ms"><Thumb {id} /></span>{/each}</div>
  {:else}<div class="emoji" aria-hidden="true">🌿</div>{/if}

  <h1>{healed ? `${plural(healed, "photo")} healed` : left ? "Round done" : "That's all for now"}</h1>
  {#if labels.length}<p class="labels">{labels.slice(0, 3).join(" · ")}{labels.length > 3 ? ` · +${labels.length - 3}` : ""}</p>{/if}
  <p class="ica-muted">{[cards && `${plural(cards, "card")} healed`, skipped && `${skipped} skipped for later`].filter(Boolean).join(", ")}</p>

  {#if years.length}<p class="badge">🏅 {years.length === 1 ? `${years[0]} is now complete` : `${years.length} years are now complete: ${years.join(", ")}`}</p>{/if}
  {#if pct(now) !== pct(before) && now > before}
    <div class="health" role="img" aria-label="Library health went from {pct(before)}% to {pct(now)}%">
      <span class="track"><span class="was" style:width="{before}%"></span><span class="gain" style:left="{before}%" style:width="{now - before}%"></span></span>
      <span>Library health <b>{pct(before)}% → {pct(now)}%</b></span>
    </div>
  {/if}

  <div class="go">
    {#if left}<button class="ica-btn heal" type="button" onclick={onmore}>One more round <kbd>↵</kbd></button>
    {:else}{#each others as o (o.path)}<button class="ica-btn heal" type="button" onclick={() => navigate(o.path)}>{o.title}</button>{/each}{/if}
    <button class="ica-btn" type="button" onclick={() => navigate("/")}>{left ? "Enough for now" : "Back to the checkup"}</button>
  </div>
  {#if left}<p class="ica-muted small">{plural(left, "card")} to go{rounds > 1 ? `, about ${rounds} rounds` : ""}. They'll wait for you.</p>{/if}
</div>

<style>
  .end { display: grid; justify-items: center; gap: 12px; text-align: center; padding: 34px 16px; }
  h1, p { margin: 0; }
  h1 { font-size: clamp(1.8rem, 5vw, 2.6rem); }
  .emoji { font-size: 3.4rem; }
  .fan { display: flex; margin: 10px 0 18px; }
  .fan span { display: block; width: clamp(84px, 20vw, 128px); aspect-ratio: 1; border-radius: 14px; overflow: hidden; border: 4px solid var(--ica-bg); box-shadow: 0 6px 20px rgb(0 0 0 / .22); animation: deal .35s ease-out backwards; }
  .fan span + span { margin-left: -34px; }
  .fan span :global(.thumb) { rotate: none; }
  @keyframes deal { from { opacity: 0; transform: translateY(50px) scale(.8); } }
  .labels { font-weight: 700; }
  .badge { padding: 7px 16px; border-radius: 999px; background: var(--mh-soft); font-weight: 700; }
  .health { display: grid; justify-items: center; gap: 6px; width: min(340px, 100%); font-size: .9rem; }
  .track { position: relative; width: 100%; height: 10px; border-radius: 10px; background: var(--mh-track); overflow: hidden; }
  .track span { position: absolute; top: 0; bottom: 0; }
  .was { left: 0; background: var(--mh); opacity: .55; }
  .gain { min-width: 4px; background: var(--mh); }
  .go { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 10px; }
  .go .heal { padding: 13px 26px; font-size: 1.05rem; }
  .small { font-size: .88rem; }
  @media (prefers-reduced-motion: reduce) { .fan span { animation: none; } }
</style>
