/**
 * Saving fixes. Immich can't clear a location once it is set, so a real undo is impossible afterwards. Instead every
 * fix waits a few seconds before it is sent, and Undo simply cancels it.
 */
import { ctx, plural } from "./app.svelte.ts";
import { describeError } from "./errors.ts";
import { toIso, type Item, type Kind, type Place } from "./heal.ts";
import { photoById, refresh, setBusy } from "./library.svelte.ts";

export const UNDO_MS = 6000;
const HISTORY_MAX = 200;

export interface HistoryEntry {
  key: string; at: number; kind: Kind; ids: string[];
  /** What it was set to, for display. */
  label: string;
  /** Wall-clock times before a date change, by photo id. */
  before?: Record<string, number>;
}

interface Pending { kind: Kind; items: Item[]; label: string; onUndo: () => void; onFail?: (unsaved: Item[]) => void; timer: ReturnType<typeof setTimeout> }
export const pending = $state<{ current: { label: string; id: number } | null }>({ current: null });
/** Photos fixed since the app was opened. */
export const session = $state({ healed: 0 });

let waiting: Pending | null = null;
let seq = 0;

const idsOf = (items: Item[]) => items.map((i) => i.photo.id);

export function describeFix(kind: Kind, items: Item[]): string {
  const n = plural(items.length, "photo");
  if (kind === "location") return `${n} → ${[...new Set(items.map((i) => i.place!.label))].slice(0, 2).join(" / ")}`;
  return kind === "date" ? `New date for ${n}` : "Caption added";
}

/** Queue a fix. A fix that was still waiting is sent right away. `onFail` gets the photos that couldn't be saved. */
export function heal(kind: Kind, items: Item[], onUndo: () => void, onFail?: (unsaved: Item[]) => void): void {
  flush();
  setBusy(kind, idsOf(items), true);
  const label = describeFix(kind, items);
  waiting = { kind, items, label, onUndo, onFail, timer: setTimeout(flush, UNDO_MS) };
  pending.current = { label, id: ++seq };
}

export function undo(): void {
  if (!waiting) return;
  const { kind, items, onUndo, timer } = waiting;
  clearTimeout(timer);
  waiting = null;
  pending.current = null;
  setBusy(kind, idsOf(items), false);
  onUndo();
}

export function flush(): void {
  if (!waiting) return;
  const { kind, items, onFail, timer } = waiting;
  clearTimeout(timer);
  waiting = null;
  pending.current = null;
  const saved: Item[] = [];
  void save(kind, items, saved).catch((e) => {
    ctx().ui.toast(`Couldn't save that: ${describeError(e)}`, { type: "error" });
    onFail?.(items.filter((i) => !saved.includes(i)));
  });
}

/** Sends a fix to Immich and records it. Photos that couldn't be saved return to the queue. `saved` is filled along the way. */
export async function save(kind: Kind, items: Item[], saved: Item[] = []): Promise<void> {
  const c = ctx();
  const ids = idsOf(items);
  setBusy(kind, ids, true);
  let error: unknown;
  const before = kind === "date" ? Object.fromEntries(items.map((i) => [i.photo.id, i.photo.ts])) : undefined;
  try {
    if (kind === "location") {
      const spots = new Map<string, { place: Place; items: Item[] }>();
      for (const i of items) {
        const k = `${i.place!.lat},${i.place!.lng}`;
        (spots.get(k) ?? spots.set(k, { place: i.place!, items: [] }).get(k)!).items.push(i);
      }
      for (const s of spots.values()) {
        await c.immich.assets.updateMany(idsOf(s.items), { latitude: s.place.lat, longitude: s.place.lng });
        saved.push(...s.items);
      }
    } else {
      const queue = [...items];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let i = queue.shift(); i && !error; i = queue.shift()) {
          try {
            await c.immich.assets.update(i.photo.id, kind === "date" ? { dateTimeOriginal: toIso(i.ts!) } : { description: i.caption! });
            saved.push(i);
          } catch (e) { error = e; }
        }
      }));
    }
  } catch (e) { error = e; }

  for (const i of saved) {
    const p = photoById(i.photo.id);
    if (!p) continue;
    if (kind === "location") p.place = i.place!;
    else if (kind === "date") { p.ts = i.ts!; p.taken = Date.parse(toIso(i.ts!)); p.zone = "set"; }
    else p.hasCaption = !!i.caption;
  }
  setBusy(kind, ids, false);
  session.healed += saved.length;
  if (saved.length) await remember(kind, saved, before);
  if (error) throw error;
}

// ---------------------------------------------------------------- history

async function remember(kind: Kind, items: Item[], before?: Record<string, number>): Promise<void> {
  const st = ctx().storage;
  const at = Date.now();
  const key = `history:${at}-${Math.random().toString(36).slice(2, 6)}`;
  const label = kind === "caption" ? items[0]!.caption! : describeFix(kind, items);
  const entry: HistoryEntry = { key, at, kind, ids: idsOf(items), label, before };
  try {
    await st.set(key, entry);
    const keys = await st.keys("history:");
    for (const k of keys.slice(0, Math.max(0, keys.length - HISTORY_MAX))) await st.delete(k);
  } catch (e) {
    console.warn("History could not be saved", e); // the fix itself went through
  }
}

export async function history(): Promise<HistoryEntry[]> {
  const st = ctx().storage;
  const all = await Promise.all((await st.keys("history:")).slice(-HISTORY_MAX).map((k) => st.get<HistoryEntry>(k)));
  return all.filter((e): e is HistoryEntry => !!e).sort((a, b) => b.at - a.at);
}

/** Puts dates back, or removes a caption. Places can't be cleared in Immich, only changed. */
export async function revert(entry: HistoryEntry): Promise<void> {
  const c = ctx();
  if (entry.kind === "location") throw new Error("Immich can't clear a place");
  for (const id of entry.ids) {
    const ts = entry.before?.[id];
    if (entry.kind === "date" && ts === undefined) continue;
    await c.immich.assets.update(id, entry.kind === "date" ? { dateTimeOriginal: toIso(ts!) } : { description: "" });
    const p = photoById(id);
    if (p && entry.kind === "date") { p.ts = ts!; p.taken = Date.parse(toIso(ts!)); }
    else if (p) p.hasCaption = false;
  }
  await c.storage.delete(entry.key);
  refresh();
}
