<script lang="ts">
  import { onMount } from "svelte";
  import { ctx, formatDay, formatTime } from "../lib/app.svelte.ts";
  import type { Group } from "../lib/heal.ts";
  import Thumb from "./Thumb.svelte";

  let { group, answer, start = 0, included, ontoggle, onclose }: {
    group: Group; answer: string; start?: number; included: (id: string) => boolean; ontoggle: (id: string) => void; onclose: () => void;
  } = $props();

  // The photos to fix come first, then the ones the suggestion is based on.
  const slides = $derived([
    ...group.items.map((i) => ({ photo: i.photo, ts: i.ts, note: null as string | null })),
    ...group.evidence.map((e) => ({ photo: e.photo, ts: undefined, note: e.note })),
  ]);
  // svelte-ignore state_referenced_locally
  let index = $state(start);
  const now = $derived(slides[index]!);
  const total = $derived(group.items.length);
  const at = (ts: number) => `${formatDay(ts)}, ${formatTime(ts)}`;

  let dialog: HTMLDialogElement;
  let strip: HTMLElement;
  const go = (step: number) => { index = Math.min(slides.length - 1, Math.max(0, index + step)); };

  onMount(() => {
    dialog.showModal();
    const before = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = before; };
  });
  $effect(() => {
    strip.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
    for (const s of [slides[index + 1], slides[index - 1]]) if (s) new Image().src = ctx().immich.assets.thumbnailUrl(s.photo.id, "preview");
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
    else return;
    e.preventDefault();
  }
  let touchX: number | null = null;
  function ontouchend(e: TouchEvent) {
    const dx = touchX === null ? 0 : e.changedTouches[0]!.clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
  }
</script>

<dialog bind:this={dialog} {onclose} {onkeydown} aria-label="Photos for {answer}">
  <header>
    <div class="what"><b>{{ location: "📍", date: "🗓️", caption: "💬" }[group.kind]} {answer}</b><br /><span class="ica-muted">{group.reason}</span></div>
    <button class="ica-btn" type="button" onclick={() => dialog.close()}>Done</button>
  </header>

  <div class="stage" role="presentation" ontouchstart={(e) => (touchX = e.touches.length === 1 ? e.touches[0]!.clientX : null)} {ontouchend}>
    {#key now.photo.id}
      <div class="under" aria-hidden="true"><Thumb id={now.photo.id} fit="contain" /></div>
      <div class={["over", { off: !now.note && !included(now.photo.id) }]}><Thumb id={now.photo.id} size="preview" fit="contain" clear alt={now.photo.name} video={now.photo.video} /></div>
    {/key}
    <button class="nav prev" type="button" aria-label="Previous photo" disabled={index === 0} onclick={() => go(-1)}>‹</button>
    <button class="nav next" type="button" aria-label="Next photo" disabled={index === slides.length - 1} onclick={() => go(1)}>›</button>
  </div>

  <div class="info">
    <div class="facts" aria-live="polite">
      {#if now.note}<b>Used as a clue: {now.note}</b><br /><span class="ica-muted">{now.photo.place && group.kind === "location" ? `${now.photo.place.label} · ` : ""}{at(now.photo.ts)}</span>
      {:else}<b>{index + 1} of {total}</b> <span class="ica-muted name">{now.photo.name}</span><br />
        <span class="ica-muted">{#if group.kind === "date" && now.ts !== undefined}{at(now.photo.ts)} → <strong>{at(now.ts)}</strong>{:else}Taken {at(now.photo.ts)}{/if}</span>{/if}
    </div>
    {#if !now.note && total > 1}
      <label class="inc"><input type="checkbox" checked={included(now.photo.id)} onchange={() => ontoggle(now.photo.id)} /> Heal this one</label>
    {/if}
    {#if ctx().host.immichPublicUrl}<button class="link" type="button" onclick={() => void ctx().ui.openInImmich("asset", now.photo.id)}>Open in Immich ↗</button>{/if}
  </div>

  <div class="strip" bind:this={strip}>
    {#each slides as s, i (`${i}:${s.photo.id}`)}
      {#if i === total}<span class="sep">Clues</span>{/if}
      <button type="button" data-i={i} class={{ on: i === index, off: !s.note && !included(s.photo.id) }} aria-label="Show {s.photo.name}" aria-current={i === index} onclick={() => (index = i)}><Thumb id={s.photo.id} /></button>
    {/each}
  </div>
</dialog>

<style>
  dialog { box-sizing: border-box; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; border: 0; padding: 14px clamp(12px, 3vw, 28px) var(--dock); background: var(--ica-bg); color: var(--ica-fg); }
  dialog[open] { display: flex; flex-direction: column; gap: 10px; }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
  .what { min-width: 0; font-size: .92rem; }
  .what b { font-size: 1.1rem; }
  .stage { position: relative; flex: 1; min-height: 0; border-radius: 16px; overflow: hidden; background: var(--ica-surface); touch-action: pan-y pinch-zoom; }
  .under, .over { position: absolute; inset: 0; }
  .over.off { opacity: .4; }
  .nav { position: absolute; top: 50%; translate: 0 -50%; width: 46px; height: 46px; border: 0; border-radius: 50%; background: rgb(0 0 0 / .55); color: #fff; font-size: 1.7rem; line-height: 1; cursor: pointer; }
  .nav:disabled { opacity: 0; pointer-events: none; }
  .prev { left: 10px; } .next { right: 10px; }
  .info { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; font-size: .9rem; }
  .facts { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
  .inc { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; }
  .inc input { width: 20px; height: 20px; accent-color: var(--mh); }
  .strip { display: flex; align-items: center; gap: 6px; overflow-x: auto; padding: 4px; flex: none; }
  .strip button { flex: 0 0 56px; height: 56px; padding: 0; border: 0; border-radius: 8px; overflow: hidden; cursor: pointer; background: none; }
  .strip .on { box-shadow: 0 0 0 3px var(--mh); }
  .strip .off { opacity: .35; filter: grayscale(1); }
  .sep { flex: none; padding: 0 4px 0 12px; font-size: .8rem; font-weight: 700; color: var(--ica-muted); }
  button:focus-visible { outline: 3px solid var(--mh); outline-offset: 2px; }
</style>
