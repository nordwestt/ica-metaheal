<script lang="ts">
  import YearBars from "../components/YearBars.svelte";
  import Thumb from "../components/Thumb.svelte";
  import { ctx, formatDay, navigate, plural } from "../lib/app.svelte.ts";
  import { cardsOf, certain, ROUND } from "../lib/deck.ts";
  import type { Group, Kind } from "../lib/heal.ts";
  import { analysis, isSkipped, library, rescan } from "../lib/library.svelte.ts";
  import { session } from "../lib/fixes.svelte.ts";

  const a = $derived(analysis());
  const score = $derived(a.total ? Math.floor((a.healthy / a.total) * 100) : 0);
  const cardsReady = $derived(cardsOf(a, "mix", isSkipped));
  const inRound = $derived(cardsReady.slice(0, ROUND));
  const count = (gs: Group[]) => gs.reduce((n, g) => n + g.items.length, 0);
  const sure = $derived(certain(a));
  const KINDS: { kind: Kind; icon: string; title: string; todo: string; fine: string }[] = [
    { kind: "location", icon: "📍", title: "Where was this?", todo: "without a place", fine: "Every photo has a place." },
    { kind: "date", icon: "🗓️", title: "When was this?", todo: "with a doubtful date", fine: "All dates look right." },
    { kind: "caption", icon: "💬", title: "What's the story?", todo: "without a caption", fine: "All your favorites have a caption." },
  ];
  const suggested = (kind: Kind) => a.groups[kind].filter((g) => g.confidence !== "none").reduce((n, g) => n + g.items.length, 0);
  const cards = $derived(KINDS.filter((k) => k.kind !== "caption" || ctx().settings.get().captions !== false)
    .map((k) => ({ ...k, n: a.missing[k.kind], s: suggested(k.kind) })));
  const verdict = $derived(!library.done ? "Checking your library…" : score === 100 ? "In perfect health!" : score >= 90 ? "In great shape" : score >= 70 ? "Doing well, with a few gaps" : "Let's fill in the blanks");
  function openYear(year: number) {
    const has = (kind: Kind) => a.groups[kind].some((g) => new Date(g.items[0]!.photo.ts).getUTCFullYear() === year);
    navigate(`/heal/${KINDS.map((k) => k.kind).find(has) ?? "location"}/${year}`);
  }
  const R = 52, C = 2 * Math.PI * R;
</script>

<div class="ica-page mh">
  <header>
    <div class="ring" role="img" aria-label="{score}% of your photos are complete">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={R} stroke="var(--mh-track)" />
        <circle cx="60" cy="60" r={R} stroke="var(--mh)" class="value" stroke-dasharray={C} stroke-dashoffset={C * (1 - score / 100)} stroke-linecap={score ? "round" : "butt"} />
      </svg>
      <b>{score}<small>%</small></b>
    </div>
    <div>
      <h1>{verdict}</h1>
      {#if library.error}
        <p class="err">The checkup stopped: {library.error} <button class="link" type="button" onclick={() => void rescan()}>Try again</button></p>
      {:else}
        <p class="ica-muted">
          {#if library.scanning}{plural(library.checked, "photo")} checked{library.reached !== null ? `, back to ${formatDay(library.reached)}` : ""}. You can start already.
          {:else}{a.healthy.toLocaleString()} of {plural(a.total, "photo")} have a place and a date you can trust.
            <button class="link" type="button" onclick={() => void rescan()}>Check again</button>{/if}
        </p>
      {/if}
      {#if session.healed}<p class="healed">✚ {plural(session.healed, "photo")} healed. Nice work!</p>{/if}
    </div>
  </header>
  {#if library.scanning}<div class="scan" aria-hidden="true"></div>{/if}

  {#if inRound.length}
    <button class="quick" type="button" onclick={() => navigate("/round")}>
      <span class="stack" aria-hidden="true">{#each inRound.slice(0, 3) as g (g.id)}<span><Thumb id={g.items[0]!.photo.id} /></span>{/each}</span>
      <span class="grow"><b>{inRound.length < ROUND ? plural(inRound.length, "quick question") : `${ROUND} quick questions`}, up to {plural(count(inRound), "photo")}</b><br />
        <span class="ica-muted">I think I know the answers. Just say yes, or skip.</span></span>
      <span class="ica-btn heal">Start a round</span>
    </button>
    {#if sure.length > 1}<p class="aside"><button class="link" type="button" onclick={() => navigate("/review")}>Or see the {count(sure).toLocaleString()} photos I'm pretty sure about as a list</button></p>{/if}
  {/if}

  <div class="cards">
    {#each cards as k (k.kind)}
      <button type="button" class="card" disabled={!k.n} onclick={() => navigate(`/heal/${k.kind}`)}>
        <span class="icon" aria-hidden="true">{k.icon}</span>
        <span class="title">{k.title}</span>
        {#if k.n}
          <span><b class="num">{k.n.toLocaleString()}</b> {k.todo}</span>
          <span class="ica-muted">{k.s === k.n ? "I have an idea for all of them" : k.s ? `I have an idea for ${k.s.toLocaleString()}` : "No clues, but you may remember"}</span>
        {:else}<span class="ica-muted">{library.done ? k.fine : "Still looking…"}</span>{/if}
      </button>
    {/each}
  </div>

  {#if a.years.length > 1}<YearBars years={a.years} onpick={openYear} />{/if}
</div>

<style>
  header { display: flex; align-items: center; gap: 24px; margin: 8px 0 20px; }
  h1 { margin: 0 0 4px; font-size: clamp(1.5rem, 4vw, 2.1rem); }
  p { margin: 0; }
  .err { color: var(--ica-danger); }
  .healed { margin-top: 6px; font-weight: 700; }
  .ring { position: relative; width: 120px; flex: none; }
  .ring svg { display: block; transform: rotate(-90deg); }
  .ring circle { fill: none; stroke-width: 11; }
  .value { transition: stroke-dashoffset .8s ease-out; }
  .ring b { position: absolute; inset: 0; display: grid; place-content: center; grid-auto-flow: column; align-items: baseline; font-size: 1.9rem; }
  .ring small { font-size: .95rem; }
  .scan { height: 3px; border-radius: 3px; margin-bottom: 20px; background: linear-gradient(90deg, var(--mh-track) 35%, var(--mh) 50%, var(--mh-track) 65%) 0 / 300% 100%; animation: slide 1.6s linear infinite; }
  @keyframes slide { from { background-position: 100% 0; } to { background-position: 0 0; } }
  .quick, .card { color: inherit; font: inherit; text-align: left; cursor: pointer; border: 1px solid var(--ica-border); border-radius: 16px; background: var(--ica-surface); transition: border-color .15s, transform .15s; }
  .quick { width: 100%; display: flex; align-items: center; gap: 18px; padding: 20px 22px; margin-bottom: 8px; font-size: 1.05rem; background: var(--mh-soft); border-color: transparent; }
  .quick:hover, .card:hover:not(:disabled) { border-color: var(--mh); transform: translateY(-1px); }
  .quick:focus-visible, .card:focus-visible { outline: 2px solid var(--mh); outline-offset: 2px; }
  .aside { margin: 0 6px 18px; font-size: .9rem; }
  .stack { display: flex; flex: none; }
  .stack > span { width: 62px; height: 62px; border-radius: 10px; overflow: hidden; border: 2px solid var(--ica-bg); }
  .stack > span + span { margin-left: -20px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; margin-bottom: 16px; }
  .card { display: grid; gap: 3px; padding: 18px; align-content: start; }
  .card:disabled { cursor: default; opacity: .7; }
  .icon { font-size: 1.7rem; }
  .title { font-weight: 800; font-size: 1.12rem; margin-bottom: 4px; }
  .num { font-size: 1.35rem; }
  @media (max-width: 560px) { header { gap: 16px; } .ring { width: 92px; } .ring b { font-size: 1.5rem; } .quick .ica-btn { display: none; } }
  @media (prefers-reduced-motion: reduce) { .scan { animation: none; } .value, .card, .quick { transition: none; } }
</style>
