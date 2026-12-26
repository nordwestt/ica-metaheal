<script lang="ts">
  import { matchRoute } from "@immich-community-apps/sdk";
  import { onMount } from "svelte";
  import { ctx } from "./lib/app.svelte.ts";
  import { flush } from "./lib/fixes.svelte.ts";
  import type { Kind } from "./lib/heal.ts";
  import { refresh, scan } from "./lib/library.svelte.ts";
  import Snackbar from "./components/Snackbar.svelte";
  import Heal from "./routes/Heal.svelte";
  import History from "./routes/History.svelte";
  import Home from "./routes/Home.svelte";
  import Review from "./routes/Review.svelte";

  let path = $state(ctx().router.path);
  onMount(() => {
    void scan();
    const offs = [
      ctx().router.onChange((p) => { path = p; scrollTo(0, 0); }),
      ctx().settings.onChange(refresh),
    ];
    // Don't lose a fix that is still waiting for a possible undo.
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    addEventListener("pagehide", flush);
    return () => { offs.forEach((off) => off()); document.removeEventListener("visibilitychange", onHide); removeEventListener("pagehide", flush); };
  });

  const route = $derived.by(() => {
    const m = matchRoute("/heal/:kind", path) ?? matchRoute("/heal/:kind/:year", path);
    if (m && ["location", "date", "caption"].includes(m.kind!)) return { name: "heal" as const, kind: m.kind as Kind, year: m.year ? Number(m.year) : null };
    if (matchRoute("/round", path)) return { name: "heal" as const, kind: "mix" as const, year: null };
    if (matchRoute("/review", path)) return { name: "review" as const };
    if (matchRoute("/history", path)) return { name: "history" as const };
    return { name: "home" as const };
  });
</script>

{#key path}
  {#if route.name === "heal"}
    <Heal deck={route.kind} year={route.year} />
  {:else if route.name === "review"}
    <Review />
  {:else if route.name === "history"}
    <History />
  {:else}
    <Home />
  {/if}
{/key}
<Snackbar />
