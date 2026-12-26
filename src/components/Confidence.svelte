<script lang="ts">
  import type { Confidence } from "../lib/heal.ts";
  let { level }: { level: Confidence } = $props();
  const INFO = { sure: [3, "Pretty sure"], likely: [2, "Likely"], guess: [1, "Just a guess"], none: [0, "No clue"] } as const;
  const [dots, label] = $derived(INFO[level]);
</script>

<span class="badge"><span class="dots" aria-hidden="true">{#each [1, 2, 3] as d (d)}<i class={{ on: d <= dots }}></i>{/each}</span>{label}</span>

<style>
  .badge { display: inline-flex; align-items: center; gap: 7px; padding: 3px 11px; border-radius: 999px; background: var(--mh-soft); font-size: .8rem; font-weight: 700; white-space: nowrap; }
  .dots { display: inline-flex; gap: 3px; }
  i { width: 7px; height: 7px; border-radius: 50%; border: 1.5px solid var(--mh); }
  i.on { background: var(--mh); }
</style>
