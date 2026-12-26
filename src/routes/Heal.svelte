<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import Confidence from "../components/Confidence.svelte";
  import PlacePicker from "../components/PlacePicker.svelte";
  import RoundEnd from "../components/RoundEnd.svelte";
  import Thumb from "../components/Thumb.svelte";
  import Viewer from "../components/Viewer.svelte";
  import { ctx, formatDay, formatSpan, navigate, plural, settings } from "../lib/app.svelte.ts";
  import { confetti } from "../lib/confetti.ts";
  import { cardsOf, picksFor, ROUND, type Deck } from "../lib/deck.ts";
  import { describeError } from "../lib/errors.ts";
  import { heal, undo } from "../lib/fixes.svelte.ts";
  import { shiftTo, type Group, type Item, type Kind, type Place } from "../lib/heal.ts";
  import { allPhotos, analysis, isSkipped, library, setDismissed, setSkipped } from "../lib/library.svelte.ts";
  import { swipe } from "../lib/swipe.svelte.ts";

  let { deck, year }: { deck: Deck; year: number | null } = $props();
  const TITLES: Record<Deck, string> = { mix: "Quick round", location: "Places", date: "Dates", caption: "Captions" };

  // The queue is a snapshot, so cards don't jump around while the scan finds more. New ones are added at the end.
  let queue = $state.raw<Group[]>([]);
  let index = $state(0);
  const seen = new Set<string>();
  const group = $derived<Group | undefined>(queue[index]);
  const kind = $derived<Kind>(group?.kind ?? (deck === "mix" ? "location" : deck));

  function pull() {
    const fresh: Group[] = [];
    for (const g of cardsOf(analysis(), deck, isSkipped)) {
      if (year !== null && new Date(g.items[0]!.photo.ts).getUTCFullYear() !== year) continue;
      // While the scan runs, a card can grow after it was shown: only bring what's new.
      const items = g.items.filter((i) => !seen.has(g.kind + i.photo.id));
      if (!items.length) continue;
      for (const i of items) seen.add(g.kind + i.photo.id);
      fresh.push(items.length === g.items.length ? g : { ...g, id: `${g.kind}:${items[0]!.photo.id}`, items });
    }
    if (fresh.length) queue = [...queue, ...fresh];
  }
  $effect(() => { analysis(); if (!queue[index]) untrack(pull); });

  // ---- the round
  interface Mark { how: "healed" | "skipped" | "left"; ids: string[]; label: string }
  let marks = $state.raw<Mark[]>([]);
  let first = $state(0);
  let resting = $state(false);
  const length = $derived(Math.max(marks.length, Math.min(ROUND, queue.length - first)));
  const wins = $derived(marks.filter((m) => m.how === "healed"));
  const healed = $derived(wins.reduce((n, m) => n + m.ids.length, 0));
  const over = $derived(resting || (!group && !library.scanning && marks.length > 0));

  const health = () => { const a = analysis(); return a.total ? (a.healthy / a.total) * 100 : 0; };
  const unfinished = () => new Set(library.done ? analysis().years.filter((y) => y.healthy < y.total).map((y) => y.year) : []);
  let before = $state(untrack(health));
  let open = untrack(unfinished);
  const completed = $derived(over ? analysis().years.filter((y) => open.has(y.year) && y.healthy === y.total).map((y) => y.year) : []);

  function next(mark: Mark) {
    marks = [...marks, mark];
    index++;
    if (!queue[index]) pull();
    if (index - first >= ROUND || (!queue[index] && !library.scanning)) {
      pull();
      resting = true;
      if (healed && settings().confetti) confetti(["#0b7d63", "#4fc9a8", "#2563c9", "#ffc857"]);
    }
    scrollTo(0, 0);
  }
  function more() {
    first = index;
    marks = [];
    before = health();
    open = unfinished();
    resting = false;
    scrollTo(0, 0);
  }
  /** Shows a card again after an undo, and takes it out of the tally. */
  function restore(g: Group) {
    const p = queue.indexOf(g);
    if (p >= 0 && p < index) {
      if (p >= first) marks = marks.filter((_, i) => i !== p - first);
      else first--;
      index--;
    }
    const rest = queue.filter((x) => x !== g);
    queue = [...rest.slice(0, index), g, ...rest.slice(index)];
    resting = false;
  }
  const canGoBack = $derived(marks.at(-1)?.how === "skipped");
  function back() {
    if (!canGoBack) return undo();
    index--;
    marks = marks.slice(0, -1);
    resting = false;
    const g = queue[index]!;
    setSkipped(g.kind, g.items[0]!.photo.id, false);
  }

  // ---- the card
  const off = new SvelteSet<string>();
  let focus = $state(0);
  let editing = $state(false);
  /** Opened by hand. Otherwise the search must not take the keyboard, or ← would no longer skip. */
  let asked = $state(false);
  let chosen = $state.raw<Place | null>(null);
  let when = $state("");
  let caption = $state("");
  let showAll = $state(false);
  let viewing = $state(false);
  /** Places picked by hand, newest first: the next card is often from the same trip. */
  let recent = $state.raw<Place[]>([]);
  const picks = $derived(group?.kind === "location" ? untrack(() => picksFor(group, allPhotos(), recent)) : []);

  const toInput = (ts: number) => new Date(ts).toISOString().slice(0, 16);
  const start = (g: Group) => Math.min(...g.items.map((i) => i.ts ?? i.photo.ts));

  $effect(() => {
    const g = group;
    untrack(() => {
      off.clear();
      focus = 0;
      chosen = null;
      showAll = false;
      viewing = false;
      asked = false;
      editing = g?.confidence === "none" && !picks.length;
      // Without a clue, start empty: the date Immich has now is the wrong one, and must not be one key press away.
      when = g?.kind === "date" && g.confidence !== "none" ? toInput(start(g)) : "";
      caption = g?.items[0]?.caption ?? "";
      const after = queue[index + 1];
      if (after) new Image().src = ctx().immich.assets.thumbnailUrl(after.items[0]!.photo.id, "preview");
    });
  });

  const items = $derived.by<Item[]>(() => {
    if (!group) return [];
    if (kind === "location" && chosen) return group.items.map((i) => ({ ...i, place: chosen! }));
    if (kind === "date" && editing) {
      // Date.parse is lenient: Chromium reads ":00Z" as 1 January 2000.
      const t = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when) ? Date.parse(`${when}:00Z`) : NaN;
      return Number.isNaN(t) ? group.items.map((i) => ({ ...i, ts: undefined })) : shiftTo(group.items, t);
    }
    if (kind === "caption") return group.items.map((i) => ({ ...i, caption: caption.trim() || undefined }));
    return group.items;
  });
  const picked = $derived(items.filter((i) => !off.has(i.photo.id)));
  const ready = $derived(picked.length > 0 && picked.every((i) => (kind === "location" ? i.place : kind === "date" ? i.ts !== undefined : i.caption)));
  const answer = $derived.by(() => {
    if (kind === "location") return (chosen ?? group?.items[0]?.place)?.label;
    const times = items.map((i) => i.ts).filter((t) => t !== undefined);
    if (kind !== "date" || !times.length) return undefined;
    return formatSpan(times);
  });
  const question = $derived.by(() => {
    const these = items.length > 1 ? "these" : "this", was = items.length > 1 ? "were" : "was";
    if (kind === "caption") return { lead: "", title: "What's the story here?" };
    if (!answer) return { lead: "", title: `${kind === "location" ? "Where" : "When"} ${was} ${these} taken?` };
    return { lead: `${was[0]!.toUpperCase()}${was.slice(1)} ${these} taken${kind === "location" ? " in" : ""}`, title: `${answer}?` };
  });
  const nearby = $derived([...new Map((group?.evidence ?? []).filter((e) => e.photo.place).map((e) => [e.photo.place!.label, e.photo.place!])).values()]);
  const shown = $derived(showAll || items.length <= 6 ? items : items.slice(0, 5));
  const big = $derived(items[Math.min(focus, items.length - 1)]);

  let card = $state<HTMLElement>();
  function apply(from = 0) {
    if (!group) return;
    if (!ready) {
      card?.animate([0, -9, 8, -5, 0].map((x) => ({ transform: `translateX(${x}px)` })), 260);
      return;
    }
    const g = group, fixing = picked.map((i) => ({ ...i }));
    if (chosen) recent = [chosen, ...recent.filter((r) => r.label !== chosen!.label)].slice(0, 4);
    drag.fly(card, 1, from);
    next({ how: "healed", ids: fixing.map((i) => i.photo.id), label: g.kind === "location" ? answer!.split(",")[0]! : g.kind === "date" ? `${new Date(fixing[0]!.ts!).getUTCFullYear()}` : "Captions" });
    heal(g.kind, fixing, () => restore(g), (unsaved) => {
      const ids = new Set(unsaved.map((i) => i.photo.id));
      if (ids.size) queue = [...queue, { ...g, id: `${g.id}:again`, items: g.items.filter((i) => ids.has(i.photo.id)) }];
    });
  }
  function skip(from = 0) {
    if (!group) return;
    const g = group;
    setSkipped(g.kind, g.items[0]!.photo.id, true);
    drag.fly(card, -1, from);
    next({ how: "skipped", ids: [], label: "" });
  }
  async function leave() {
    if (!group) return;
    const k = kind, ids = picked.map((i) => i.photo.id);
    drag.fly(card, -1, 0);
    next({ how: "left", ids: [], label: "" });
    try {
      await setDismissed(k, ids, true);
      ctx().ui.toast(`Okay, I won't ask about ${ids.length === 1 ? "that one" : "those"} again`);
    } catch (e) { ctx().ui.toast(describeError(e), { type: "error" }); }
  }
  function toggle(id: string) { if (!off.delete(id)) off.add(id); }
  function edit() { chosen = null; asked = true; editing = true; }
  function pick(p: Place) { chosen = p; editing = false; }

  const drag = swipe({ right: (x) => apply(x), left: (x) => skip(x), allowed: () => ready });

  onMount(() => {
    ctx().ui.setTitle(TITLES[deck]);
    // On phones the bottom belongs to the buttons and the reason: the Undo bar goes to the top (see Snackbar).
    document.documentElement.dataset.snack = "top";
    const onKey = (e: KeyboardEvent) => {
      if (viewing || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && (el as HTMLInputElement).type !== "checkbox";
      if (e.key === "Escape" && typing) return el.blur();
      if (typing || ((e.key === "Enter" || e.key === " ") && el.tagName === "BUTTON")) return;
      const k = e.key.toLowerCase();
      if (k === "u" || k === "backspace") back();
      else if (over || !group) return;
      else if (k === "enter" || k === "arrowright") apply();
      else if (k === "arrowleft" || k === "s") skip();
      else if (k === " ") viewing = true;
      else if (k === "e" && kind !== "caption") edit();
      else if (/^[1-4]$/.test(k) && picks[Number(k) - 1]) pick(picks[Number(k) - 1]!.place);
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", onKey);
    return () => { removeEventListener("keydown", onKey); delete document.documentElement.dataset.snack; ctx().ui.setTitle(null); };
  });

  const others = $derived((["location", "date", "caption"] as Kind[]).filter((k) => k !== deck && analysis().missing[k] > 0).map((k) => ({ title: `${TITLES[k]} next`, path: `/heal/${k}${year !== null ? `/${year}` : ""}` })));
</script>

<div class="ica-page mh">
  <nav>
    <button class="link" type="button" onclick={() => navigate("/")}>← Checkup</button>
    <span class="grow"></span>
    {#if canGoBack && !over}<button class="link" type="button" onclick={back}>↩ Last card <kbd>U</kbd></button>{/if}
    {#if year !== null}<button class="chip" type="button" onclick={() => navigate(`/heal/${deck}`)}>{year} ✕<span class="sr"> show all years</span></button>{/if}
    {#if healed && !over}{#key healed}<span class="tally" aria-label="{healed} photos healed this round">✚ {healed}</span>{/key}{/if}
  </nav>
  {#if length}
    <div class="round" role="img" aria-label="Card {Math.min(index - first + 1, length)} of {length} in this round">
      {#each { length } as _, i (i)}<i class={[marks[i]?.how, { now: !over && i === index - first }]}></i>{/each}
    </div>
  {/if}

  {#if over}
    <RoundEnd {healed} cards={wins.length} skipped={marks.filter((m) => m.how === "skipped").length} photos={wins.map((m) => m.ids[0]!)} labels={[...new Set(wins.map((m) => m.label))]}
      {before} now={health()} years={completed} left={queue.length - index} onmore={more} {others} />
  {:else if group && big}
    <div class={["deck", { piled: queue.length > index + 1 }]}>
    {#key group}
      <article bind:this={card} class={{ dragging: drag.on }} style:transform={drag.on ? `translateX(${drag.x}px) rotate(${drag.x / 45}deg)` : null}
        onpointerdown={drag.down} onpointermove={drag.move} onpointerup={drag.up} onpointercancel={drag.cancel} onclickcapture={drag.click}>
        <span class="stamp yes" aria-hidden="true" style:opacity={drag.x > 0 ? drag.x / 110 : 0}>{ready ? "Heal" : "Where?"}</span>
        <span class="stamp no" aria-hidden="true" style:opacity={drag.x < 0 ? -drag.x / 110 : 0}>Skip</span>
        <div class="photos">
          <button class="big" type="button" aria-label="See {big.photo.name} large" onclick={() => (viewing = true)}>{#key big.photo.id}<Thumb id={big.photo.id} size="preview" fit="contain" alt={big.photo.name} video={big.photo.video} />{/key}<span class="zoom" aria-hidden="true">⤢ <kbd>Space</kbd></span></button>
          <div class="cap">
            <span class="name">{big.photo.name}</span>
            {#if ctx().host.immichPublicUrl}<button class="link" type="button" onclick={() => void ctx().ui.openInImmich("asset", big.photo.id)}>Open in Immich ↗</button>{/if}
          </div>
          {#if items.length > 1}
            <div class="strip">
              {#each shown as item, i (item.photo.id)}
                <div class={["mini", { off: off.has(item.photo.id), focus: i === focus }]}>
                  <button type="button" class="see" onclick={() => (focus = i)} aria-label="Show {item.photo.name}"><Thumb id={item.photo.id} video={item.photo.video} /></button>
                  <input type="checkbox" checked={!off.has(item.photo.id)} onchange={() => toggle(item.photo.id)} aria-label="Include {item.photo.name}" />
                  {#if kind === "date" && item.ts !== undefined}<span class="to">{formatDay(item.ts)}</span>{/if}
                </div>
              {/each}
              {#if items.length > shown.length}<button type="button" class="more" onclick={() => (showAll = true)}>+{items.length - shown.length}</button>{/if}
            </div>
          {/if}
        </div>

        <div class="side">
          <div class="ica-row"><Confidence level={chosen || (editing && kind === "date" && group.confidence !== "none") ? "none" : group.confidence} /></div>
          {#if question.lead}<p class="q">{question.lead}</p>{/if}
          <h1>{question.title}</h1>

          {#if chosen}<p class="why">Your pick. <button class="link" type="button" onclick={() => { chosen = null; editing = group.confidence === "none"; }}>Undo pick</button></p>
          {:else}<p class="why">{group.reason}</p>{/if}

          {#if group.evidence.length && !chosen}
            <div class="evidence">
              {#each group.evidence as e (e.photo.id)}
                <figure><span class="ev"><Thumb id={e.photo.id} alt={e.photo.name} /></span><figcaption><b>{e.note}</b>{#if e.photo.place && kind === "location"}<br />{e.photo.place.label}{/if}</figcaption></figure>
              {/each}
            </div>
          {/if}

          <p class="ica-muted now">{kind === "date" ? "Immich now says" : "Taken"} {formatSpan(items.map((i) => i.photo.ts))}</p>

          {#if kind === "caption"}
            <input class="ica-input wide" aria-label="Caption" placeholder="A few words are enough" maxlength="1000" bind:value={caption} onkeydown={(e) => { if (e.key === "Enter") apply(); }} />
          {:else if kind === "location" && editing && !chosen}
            {#key asked}<PlacePicker {nearby} focus={asked} onpick={pick} />{/key}
          {:else if kind === "location"}
            {#if picks.length && !chosen}
              <div class="picks">
                <span class="ica-muted">{answer ? "Or was it" : "Maybe it was"}</span>
                {#each picks as p, i (p.place.label)}<button type="button" class="ica-btn" onclick={() => pick(p.place)}><kbd>{i + 1}</kbd> <span><b>{p.place.label}</b><br /><small>{p.note}</small></span></button>{/each}
              </div>
            {/if}
            <button class="link" type="button" onclick={edit}>{answer ? "Somewhere else" : "Search for a place"} <kbd>E</kbd></button>
          {:else if editing}
            <label class="when">{items.length > 1 ? "The first photo was taken" : "Taken"}
              <input class="ica-input" type="datetime-local" bind:value={when} />
              {#if items.length > 1}<span class="ica-muted">The others keep their distance in time.</span>{/if}
            </label>
          {:else}
            <button class="link" type="button" onclick={() => (editing = true)}>Another date <kbd>E</kbd></button>
          {/if}
          <button class="link" type="button" onclick={leave}>Leave as is, don't ask again</button>

          <div class="actions">
            <button class="ica-btn" type="button" onclick={() => skip()}><kbd>←</kbd> Skip</button>
            <button class="ica-btn heal main" type="button" disabled={!ready} onclick={() => apply()}>✚ {kind === "caption" ? "Save caption" : `Yes, heal ${plural(picked.length, "photo")}`} <kbd>→</kbd></button>
          </div>
        </div>
      </article>
    {/key}
    </div>
  {:else if library.scanning}
    <div class="done"><div class="ica-spinner"></div><p>Still reading your library: {plural(library.checked, "photo")} so far{library.reached !== null ? `, back to ${formatDay(library.reached)}` : ""}.</p></div>
  {:else if library.error}
    <div class="done"><p>The checkup stopped: {library.error}</p><button class="ica-btn" type="button" onclick={() => navigate("/")}>Back to the checkup</button></div>
  {:else}
    <div class="done">
      <div class="emoji" aria-hidden="true">🌿</div>
      <h1>Nothing to do{year !== null ? ` in ${year}` : ""}</h1>
      <div class="ica-row">
        {#each others as o (o.path)}<button class="ica-btn heal" type="button" onclick={() => navigate(o.path)}>{o.title}</button>{/each}
        <button class="ica-btn" type="button" onclick={() => navigate("/")}>Back to the checkup</button>
      </div>
    </div>
  {/if}
</div>

{#if viewing && group}
  <Viewer group={{ ...group, items }} answer={answer ?? "No idea yet"} start={Math.min(focus, items.length - 1)} included={(id) => !off.has(id)} ontoggle={toggle} onclose={() => (viewing = false)} />
{/if}

<style>
  nav { display: flex; align-items: center; gap: 14px; }
  .chip { border: 0; border-radius: 999px; padding: 4px 12px; background: var(--mh-soft); color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
  .tally { padding: 3px 12px; border-radius: 999px; background: var(--mh); color: var(--mh-fg); font-weight: 800; animation: bump .35s ease-out; }
  @keyframes bump { 40% { scale: 1.25; } }
  .round { display: flex; gap: 5px; margin: 8px 0 18px; }
  .round i { flex: 1; height: 6px; border-radius: 6px; background: var(--mh-track); transition: background .25s; }
  .round .healed { background: var(--mh); }
  .round .skipped, .round .left { background: var(--ica-muted); opacity: .55; }
  .round .now { box-shadow: 0 0 0 2px var(--mh); background: var(--ica-bg); }
  .deck { position: relative; }
  .deck.piled::before { content: ""; position: absolute; inset: 20px 14px -9px; border-radius: 22px; background: var(--ica-surface); border: 1px solid var(--ica-border); }
  .stamp { position: absolute; z-index: 3; top: 34px; padding: 4px 18px; border: 5px solid; border-radius: 12px; background: var(--ica-bg); font-size: 2rem; font-weight: 900; text-transform: uppercase; letter-spacing: .06em; pointer-events: none; }
  .yes { left: 30px; color: var(--mh); rotate: -12deg; }
  .no { right: 30px; color: var(--ica-muted); rotate: 12deg; }
  article { position: relative; padding: 18px; border-radius: 22px; background: var(--ica-bg); border: 1px solid var(--ica-border); box-shadow: 0 6px 26px rgb(0 0 0 / .1); touch-action: pan-y; transition: transform .22s ease-out; display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(300px, 1fr); gap: 30px; animation: in .2s ease-out; }
  article.dragging { transition: none; user-select: none; cursor: grabbing; }
  @keyframes in { from { opacity: .3; transform: scale(.965); } }
  .big { position: relative; display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: zoom-in; height: min(50vh, 500px); border-radius: 16px; overflow: hidden; }
  .big:focus-visible { outline: 3px solid var(--mh); }
  .zoom { position: absolute; right: 10px; bottom: 10px; padding: 3px 10px; border-radius: 999px; background: rgb(0 0 0 / .55); color: #fff; font-size: .85rem; }
  .cap { display: flex; justify-content: space-between; gap: 12px; font-size: .84rem; color: var(--ica-muted); margin: 6px 4px 10px; min-height: 26px; align-items: center; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
  .mini { position: relative; }
  .see { display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 0; border-radius: 10px; overflow: hidden; cursor: pointer; background: none; }
  .mini.focus .see { box-shadow: 0 0 0 3px var(--mh); }
  .see:focus-visible { outline: 3px solid var(--mh); outline-offset: 2px; }
  .mini.off .see { opacity: .35; filter: grayscale(1); }
  .mini input { position: absolute; top: 5px; left: 5px; width: 20px; height: 20px; margin: 0; accent-color: var(--mh); cursor: pointer; }
  .to { display: block; font-size: .7rem; text-align: center; color: var(--ica-muted); margin-top: 2px; }
  .more { aspect-ratio: 1; border: 1px dashed var(--ica-border); border-radius: 10px; background: none; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
  .side { display: flex; flex-direction: column; align-items: stretch; gap: 12px; }
  .side > .link { align-self: flex-start; font-weight: 500; font-size: .9rem; }
  .q { margin: 6px 0 -10px; color: var(--ica-muted); font-size: 1.05rem; }
  h1 { margin: 0; font-size: clamp(1.5rem, 3.2vw, 2.1rem); overflow-wrap: anywhere; }
  .why, .now { margin: 0; }
  .now { font-size: .88rem; }
  .evidence { display: flex; gap: 12px; flex-wrap: wrap; }
  figure { display: flex; align-items: center; gap: 10px; margin: 0; padding: 7px 14px 7px 7px; border-radius: 12px; background: var(--ica-surface); font-size: .84rem; }
  .ev { width: 58px; height: 58px; border-radius: 8px; overflow: hidden; flex: none; }
  .wide { width: 100%; }
  .when { display: grid; gap: 6px; font-weight: 600; justify-items: start; }
  .when span { font-weight: 400; font-size: .88rem; }
  .picks { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: .9rem; }
  .picks > span { flex: 1 1 100%; }
  .picks .ica-btn { text-align: left; line-height: 1.25; }
  .picks small { color: var(--ica-muted); }
  .actions { position: sticky; bottom: var(--dock); z-index: 2; display: flex; gap: 10px; margin-top: auto; padding: 10px 0 0; background: var(--ica-bg); }
  .actions .ica-btn { justify-content: center; padding: 13px 18px; }
  .main { flex: 1; font-size: 1.05rem; }
  .done { display: grid; justify-items: center; gap: 12px; text-align: center; padding: 60px 16px; }
  .done p { margin: 0; }
  .emoji { font-size: 3.4rem; }
  @media (max-width: 820px) {
    article { grid-template-columns: minmax(0, 1fr); gap: 16px; }
    .big { height: 30vh; }
    article { padding: 12px; }
    .stamp { top: 24px; }
    .actions { padding: 10px 0; }
    .strip { display: flex; overflow-x: auto; padding: 4px; } .mini, .more { flex: 0 0 60px; }
  }
  @media (prefers-reduced-motion: reduce) { article { animation: none; } }
</style>
