/** Reads the library page by page and keeps the analysis up to date. */
import { ctx, settings } from "./app.svelte.ts";
import { describeError } from "./errors.ts";
import { analyze, toPhoto, type AlbumInfo, type Analysis, type Kind, type Photo } from "./heal.ts";

const PAGE = 1000;
const MAX_ALBUMS = 200;

const photos = new Map<string, Photo>();
let albums: AlbumInfo[] = [];
const busy = new Set<string>();
const dismissed = new Set<string>();

export const library = $state<{ scanning: boolean; done: boolean; checked: number; reached: number | null; error: string | null }>({
  scanning: false, done: false, checked: 0, reached: null, error: null,
});
let result = $state.raw<Analysis>(analyze([]));
export const analysis = () => result;

/** The last block of a UUID is 48 random bits: enough to tell photos apart at a third of the space. */
const key = (kind: Kind, id: string) => `${kind[0]}${id.slice(-12)}`;

export function refresh(): void {
  const s = settings();
  // Results are read newest first. Near the end of what has been read so far, a photo's earlier neighbours are still
  // missing, so hold those photos back rather than suggest something worse than we could a moment later.
  const edge = library.done || library.reached === null ? -Infinity : library.reached + 3 * 86_400_000;
  const all = [...photos.values()];
  result = analyze(all, {
    albums, chat: s.chat, screenshots: s.screenshots, captions: s.captions,
    ignore: (kind, id) => busy.has(kind + id) || photos.get(id)!.ts < edge,
    dismissed: (kind, id) => dismissed.has(key(kind, id)),
  });
}

/** Takes photos out of the queues while their fix is waiting or being saved. */
export function setBusy(kind: Kind, ids: string[], on: boolean): void {
  for (const id of ids) on ? busy.add(kind + id) : busy.delete(kind + id);
  refresh();
}

let started: Promise<void> | null = null;
export const scan = (): Promise<void> => (started ??= run());
export function rescan(): Promise<void> {
  if (library.scanning) return started!;
  return (started = run());
}

async function run(): Promise<void> {
  const c = ctx();
  Object.assign(library, { scanning: true, done: false, checked: 0, reached: null, error: null });
  photos.clear();
  albums = [];
  try {
    await loadDismissed();
    // Continue from the last date instead of using page numbers: fixing a date while the scan runs moves photos
    // around, which would shift the pages.
    let before: string | undefined;
    let page = 1;
    for (let round = 0; ; round++) {
      const r = await c.immich.search.metadata({ size: PAGE, page, order: "desc", withExif: true, withPeople: true, visibility: "timeline", ...(before ? { takenBefore: before } : {}) });
      // Partners' photos show up in search too, but only their owner can change them.
      for (const a of r.items) if (!a.ownerId || a.ownerId === c.user.id) photos.set(a.id, toPhoto(a));
      const last = r.items.at(-1);
      library.checked = photos.size;
      if (last) library.reached = Date.parse(last.fileCreatedAt);
      if (!r.nextPage || !last) break;
      // More than a page of photos with the very same timestamp: only then page through them.
      if (last.fileCreatedAt === before) page++;
      else { before = last.fileCreatedAt; page = 1; }
      if (round % 4 === 0) refresh();
    }
    await loadAlbums();
    library.done = true;
  } catch (e) {
    library.error = describeError(e);
  } finally {
    library.scanning = false;
    refresh();
  }
}

/** Albums are extra evidence. If they can't be read, everything else still works. */
async function loadAlbums(): Promise<void> {
  const c = ctx();
  try {
    const list = (await c.immich.albums.list()).filter((a) => a.assetCount >= 4).sort((a, b) => b.assetCount - a.assetCount).slice(0, MAX_ALBUMS);
    const queue = [...list];
    const out: AlbumInfo[] = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let a = queue.shift(); a; a = queue.shift()) {
        const members: string[] = [];
        for (let page = 1; page <= 20; page++) {
          const r = await c.immich.albums.assets(a.id, { page, size: PAGE });
          members.push(...r.items.map((x) => x.id));
          if (!r.nextPage) break;
        }
        out.push({ id: a.id, name: a.albumName, members });
      }
    }));
    albums = out.sort((a, b) => a.members.length - b.members.length); // the smallest album says the most
  } catch (e) {
    console.warn("Albums could not be read", e);
  }
}

// ---- "leave as is": remembered per user, in 16 buckets so no single value gets large

const bucketOf = (k: string) => `dismissed:${k.at(-1)}`;

async function loadDismissed(): Promise<void> {
  const st = ctx().storage;
  const lists = await Promise.all((await st.keys("dismissed:")).map((k) => st.get<string[]>(k)));
  dismissed.clear();
  for (const list of lists) list?.forEach((k) => dismissed.add(k));
  skipped = new Set((await st.get<string[]>("skipped")) ?? []);
}

export async function setDismissed(kind: Kind, ids: string[], on: boolean): Promise<void> {
  const keys = ids.map((id) => key(kind, id));
  for (const k of keys) on ? dismissed.add(k) : dismissed.delete(k);
  refresh();
  for (const b of new Set(keys.map(bucketOf))) await ctx().storage.set(b, [...dismissed].filter((k) => bucketOf(k) === b));
}

// ---- skipped cards: they stay in the queue, but don't open every round

const SKIPPED_MAX = 600;
let skipped = new Set<string>();
export const isSkipped = (kind: Kind, id: string) => skipped.has(key(kind, id));

export function setSkipped(kind: Kind, id: string, on: boolean): void {
  const k = key(kind, id);
  skipped.delete(k);
  if (on) skipped.add(k);
  if (skipped.size > SKIPPED_MAX) skipped = new Set([...skipped].slice(-SKIPPED_MAX));
  void ctx().storage.set("skipped", [...skipped]).catch(() => undefined); // only the order of the cards depends on it
}

export const photoById = (id: string) => photos.get(id);
export const allPhotos = () => photos.values();
