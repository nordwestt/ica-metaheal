/**
 * The detective work: which photos lack a trustworthy date or a place, and what the rest of the library says about
 * them. Pure functions without any SDK calls, so they can be tested with `pnpm test`.
 *
 * Times: `ts` is the local wall-clock time of a photo, stored as if it were UTC. Photos are compared by wall clock
 * because cameras without a time zone are stored in Immich as if their local time were UTC: comparing real
 * instants would put a camera hours away from the phone in the same bag.
 */
import type { Asset } from "@immich-community-apps/sdk";

export type Kind = "location" | "date" | "caption";
export type Confidence = "sure" | "likely" | "guess" | "none";
export interface Place { lat: number; lng: number; label: string }

export interface Photo {
  id: string;
  name: string;
  /** The user's own folder, for external libraries only (Immich names upload folders after the date it guessed). */
  folder: string | null;
  video: boolean;
  /** Local wall-clock time, as if UTC. */
  ts: number;
  /** The real instant, for comparing with the file's modified time. */
  taken: number;
  mtime: number;
  camera: string | null;
  zone: string | null;
  place: Place | null;
  hasCaption: boolean;
  favorite: boolean;
  people: string[];
}

export interface Item { photo: Photo; place?: Place; ts?: number; caption?: string }
export interface Evidence { photo: Photo; note: string }
export interface Group {
  id: string;
  kind: Kind;
  confidence: Confidence;
  items: Item[];
  /** Why this is suggested, in one sentence. */
  reason: string;
  evidence: Evidence[];
}
export interface AlbumInfo { id: string; name: string; members: string[] }
export interface YearStat { year: number; total: number; healthy: number }
export interface Analysis {
  groups: Record<Kind, Group[]>;
  total: number;
  healthy: number;
  missing: Record<Kind, number>;
  years: YearStat[];
}
export interface AnalyzeOptions {
  albums?: AlbumInfo[];
  /** Photos to leave alone: dismissed by the user, or being saved right now. */
  ignore?: (kind: Kind, id: string) => boolean;
  /** Dismissed problems count as healthy. */
  dismissed?: (kind: Kind, id: string) => boolean;
  screenshots?: boolean;
  chat?: boolean;
  captions?: boolean;
  now?: number;
}

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MAX_GROUP = 60;
const RANK: Record<Confidence, number> = { sure: 0, likely: 1, guess: 2, none: 3 };

// ---------------------------------------------------------------- reading assets

export function placeLabel(e: { city?: string | null; state?: string | null; country?: string | null }, lat: number, lng: number): string {
  const parts = [e.city || e.state, e.country].filter(Boolean);
  return parts.length ? [...new Set(parts)].join(", ") : `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
}

export function toPhoto(a: Asset): Photo {
  const e = a.exifInfo ?? {};
  const created = Date.parse(a.fileCreatedAt);
  const taken = e.dateTimeOriginal ? Date.parse(e.dateTimeOriginal) : created;
  // Right after an edit, dateTimeOriginal is new while localDateTime still waits for Immich's background job.
  const ts = Date.parse(a.localDateTime) + (taken - created);
  const camera = [e.make, e.model].filter(Boolean).join(" ") || null;
  const hasGps = e.latitude != null && e.longitude != null;
  return {
    id: a.id, name: a.originalFileName, video: a.type === "VIDEO", ts, taken,
    folder: a.libraryId && a.originalPath ? a.originalPath.split(/[\\/]/).slice(0, -1).join("/") : null,
    mtime: a.fileModifiedAt ? Date.parse(a.fileModifiedAt) : NaN,
    camera, zone: e.timeZone ?? null,
    place: hasGps ? { lat: e.latitude!, lng: e.longitude!, label: placeLabel(e, e.latitude!, e.longitude!) } : null,
    hasCaption: !!e.description?.trim(), favorite: a.isFavorite,
    people: (a.people ?? []).map((p) => p.name).filter(Boolean),
  };
}

/** ISO string for Immich: the wall-clock time with this browser's UTC offset on that day, so the clock time is kept. */
export function toIso(ts: number, offsetMinutes = localOffset(ts)): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${new Date(ts).toISOString().slice(0, 19)}${sign}${two(Math.floor(abs / 60))}:${two(Math.round(abs % 60))}`;
}

function localOffset(ts: number): number {
  const d = new Date(ts);
  return -new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()).getTimezoneOffset();
}

// ---------------------------------------------------------------- file names

const DATE_RE = /(?<!\d)((?:19|20)\d\d)([-_. ]?)(0[1-9]|1[0-2])\2(0[1-9]|[12]\d|3[01])(?:(?:\s+at\s+|[-_ T.]{0,3})([01]\d|2[0-3])[-_.:h ]?([0-5]\d)[-_.:m ]?([0-5]\d)(?:[-_.]?\d{1,3})?)?(?!\d)/;

/** The date in a file name such as IMG-20190704-WA0012.jpg, PXL_20210512_123456789.jpg or FB_IMG_1562245200000.jpg. */
export function dateFromName(name: string, now = Date.now()): { ts: number; precise: boolean } | null {
  const m = DATE_RE.exec(name);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[3]), Number(m[4])];
    const precise = m[5] !== undefined;
    // Without a time, noon is the least wrong. Chat apps number their files, so use that to keep the order.
    const order = Number(/-WA(\d{4})/i.exec(name)?.[1] ?? 0) % 3600;
    const ts = precise ? Date.UTC(y, mo - 1, d, Number(m[5]), Number(m[6]), Number(m[7])) : Date.UTC(y, mo - 1, d, 12) + order * 1000;
    if (new Date(ts).getUTCDate() === d && ts < now + DAY) return { ts, precise };
  }
  const ms = Number(/(?<!\d)(1\d{12})(?!\d)/.exec(name)?.[1] ?? NaN);
  if (ms > 0 && ms < now) return { ts: ms + localOffset(ms) * MIN, precise: true };
  return null;
}

/** A date in the user's own folder names: ".../2014-07-12 Skagen" or ".../2014/07". */
export function dateFromFolder(folder: string): { from: number; to: number; exact: boolean } | null {
  const segments = folder.split("/").filter(Boolean);
  for (const s of [...segments].reverse()) {
    const m = /(?<!\d)((?:19|20)\d\d)[-_. ]?(0[1-9]|1[0-2])(?:[-_. ]?(0[1-9]|[12]\d|3[01]))?(?!\d)/.exec(s);
    if (m) return range(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null);
  }
  const m = /(?:^|\/)((?:19|20)\d\d)\/(0[1-9]|1[0-2])(?:\/(0[1-9]|[12]\d|3[01]))?(?:\/|$)/.exec(folder);
  return m ? range(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null) : null;
}
const range = (y: number, m: number, d: number | null) => d
  ? { from: Date.UTC(y, m - 1, d), to: Date.UTC(y, m - 1, d + 1), exact: true }
  : { from: Date.UTC(y, m - 1, 1), to: Date.UTC(y, m, 1), exact: false };

export const isScreenshot = (name: string) => /screen[-_ ]?(shot|record)|bildschirmfoto|skærmbillede|captura de pantalla|capture d.écran/i.test(name);
export const isChat = (name: string) => /-WA\d{4}|whatsapp|^signal-|telegram|^FB_IMG|messenger|^received_/i.test(name);

const SUFFIX = /(?:[-_ ]?(?:edited|edit|bearbeitet|redigeret|effects|enhanced|cropped)|[-_ ](?:copy|kopi|kopie)|\s?\(\d{1,2}\)|~\d{1,2})$/i;
/** "IMG_2034-edited (1).jpg" → { stem: "img_2034", copy: true } */
export function stemOf(name: string): { stem: string; copy: boolean } {
  let stem = name.replace(/\.[a-z0-9]{2,5}$/i, "");
  const full = stem;
  while (SUFFIX.test(stem)) stem = stem.replace(SUFFIX, "");
  return { stem: stem.toLowerCase(), copy: stem !== full };
}

// ---------------------------------------------------------------- problems

/** Days that cameras show after their battery died. */
const RESET_DAYS = new Set([Date.UTC(1970, 0, 1), Date.UTC(1980, 0, 1), Date.UTC(2000, 0, 1)]);

/**
 * Immich never leaves a date empty: without one in the file, it uses the file's own date. So a missing date has to be
 * recognised by its shape: no camera, no time zone, and exactly the moment the file was last changed.
 */
export function dateProblem(p: Photo, now = Date.now()): "file" | "impossible" | null {
  if (p.ts > now + 2 * DAY || RESET_DAYS.has(dayOf(p.ts))) return "impossible";
  if (!p.camera && !p.zone && Math.abs(p.taken - p.mtime) <= 2000) return "file";
  return null;
}

export const dayOf = (ts: number) => Math.floor(ts / DAY) * DAY;

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function duration(ms: number): string {
  const m = Math.round(Math.abs(ms) / MIN);
  if (m < 1) return "less than a minute";
  if (m < 90) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hours`;
  return `${Math.round(h / 24)} days`;
}

/** First index whose ts is >= t, in an array sorted by ts. */
function lowerBound(xs: Photo[], t: number): number {
  let lo = 0, hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]!.ts < t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------------- suggestions

/** `key` decides which photos can share a card; `gap` is the weakest link, used in the reason. */
interface Clue { confidence: Confidence; key: string; reason: (items: Clue[]) => string; evidence: Evidence[]; place?: Place; ts?: number; gap: number }
interface AlbumClue { info: AlbumInfo; place?: { place: Place; share: string }; ts?: number }

const near = (ms: number) => (ms < 0 ? `${duration(ms)} earlier` : `${duration(ms)} later`);

function placeFromTime(p: Photo, located: Photo[]): Clue | null {
  const i = lowerBound(located, p.ts);
  const prev = located[i - 1], next = located[i];
  const a = prev ? p.ts - prev.ts : Infinity;
  const b = next ? next.ts - p.ts : Infinity;
  const gap = Math.min(a, b);
  const best = a <= b ? prev : next;
  if (!best) return null;
  const place = best.place!;
  const apart = prev && next ? distanceKm(prev.place!, next.place!) : Infinity;
  const evidence = [prev, next].filter((x): x is Photo => !!x && Math.abs(x.ts - p.ts) <= Math.max(gap, 3 * DAY)).map((x) => ({ photo: x, note: near(x.ts - p.ts) }));
  const clue = (confidence: Confidence, rule: string, reason: (gap: number) => string): Clue =>
    ({ confidence, key: `${rule}|${place.label}`, place, gap, evidence, reason: (cs) => reason(Math.max(...cs.map((c) => c.gap))) });

  if (a <= 6 * HOUR && b <= 6 * HOUR && apart <= 3) return clue("sure", "between", () => `You took photos in ${place.label} both before and after.`);
  if (gap <= 45 * MIN) {
    const moving = Math.max(a, b) <= 90 * MIN && apart > 25;
    return moving ? clue("likely", "moving", (g) => `Within ${duration(g)} of a photo from ${place.label}, but you were on the move.`)
      : clue("sure", "close", (g) => `Within ${duration(g)} of a photo from ${place.label}.`);
  }
  if (dayOf(best.ts) === dayOf(p.ts)) {
    const from = lowerBound(located, dayOf(p.ts)), to = lowerBound(located, dayOf(p.ts) + DAY);
    let spread = 0;
    for (let j = from, step = Math.max(1, Math.floor((to - from) / 200)); j < to; j += step) spread = Math.max(spread, distanceKm(place, located[j]!.place!));
    return spread <= 25 ? clue("likely", "day", () => `Your other photos from that day are from ${place.label}.`)
      : clue("guess", "day-spread", (g) => `The closest photo, ${duration(g)} away, is from ${place.label}. You went to several places that day.`);
  }
  if (a <= 3 * DAY && b <= 3 * DAY && apart <= 10) return clue("likely", "stay", () => `You were in ${place.label} the days before and after.`);
  if (gap <= 14 * HOUR) return clue("guess", "far", (g) => `The closest photo, ${duration(g)} away, is from ${place.label}.`);
  return null;
}

function albumClues(albums: AlbumInfo[], byId: Map<string, Photo>, trusted: (p: Photo) => boolean): Map<string, AlbumClue[]> {
  const out = new Map<string, AlbumClue[]>();
  for (const info of albums) {
    const members = info.members.map((id) => byId.get(id)).filter((p): p is Photo => !!p);
    const clue: AlbumClue = { info };
    const placed = members.filter((p) => p.place);
    if (placed.length >= 3) {
      // The member with most others nearby is the centre; sampling keeps huge albums fast.
      const sample = placed.filter((_, i) => i % Math.ceil(placed.length / 60) === 0);
      const near = (c: Photo) => sample.filter((p) => distanceKm(c.place!, p.place!) <= 30).length;
      const centre = sample.reduce((best, p) => (near(p) > near(best) ? p : best));
      if (near(centre) >= sample.length * 0.8) {
        const n = placed.filter((p) => distanceKm(centre.place!, p.place!) <= 30).length;
        clue.place = { place: centre.place!, share: `${n} of the ${placed.length} photos with a place` };
      }
    }
    const dated = members.filter(trusted).map((p) => p.ts).sort((a, b) => a - b);
    if (dated.length >= 3 && dated.at(-1)! - dated[0]! <= 3 * DAY) clue.ts = dated[dated.length >> 1]!;
    if (clue.place || clue.ts !== undefined) for (const id of info.members) out.set(id, [...(out.get(id) ?? []), clue]);
  }
  return out;
}

// ---------------------------------------------------------------- analysis

export function analyze(photos: Photo[], opts: AnalyzeOptions = {}): Analysis {
  const now = opts.now ?? Date.now();
  const ignore = opts.ignore ?? (() => false);
  const dismissed = opts.dismissed ?? (() => false);
  const byId = new Map(photos.map((p) => [p.id, p]));
  const problems = new Map<string, "file" | "impossible">();
  for (const p of photos) {
    const d = dateProblem(p, now);
    if (!d) continue;
    // A file name that agrees with the file's date confirms it, so the photo can be placed by time as well.
    const named = d === "file" ? dateFromName(p.name, now) : null;
    if (!named || Math.abs(named.ts - p.ts) > DAY) problems.set(p.id, d);
  }

  const trusted = (p: Photo) => !problems.has(p.id);
  const byTime = [...photos].sort((a, b) => a.ts - b.ts);
  const located = byTime.filter((p) => p.place && trusted(p));
  const albums = albumClues(opts.albums ?? [], byId, trusted);

  const stems = new Map<string, Photo[]>();
  const series = new Map<string, { n: number; photo: Photo }[]>();
  for (const p of photos) {
    if (!trusted(p)) continue;
    const { stem, copy } = stemOf(p.name);
    if (copy) continue;
    stems.set(stem, [...(stems.get(stem) ?? []), p]);
    const m = /^(.*?\D)(\d{3,6})$/.exec(stem);
    if (m && !dateFromName(p.name, now)) (series.get(m[1]!) ?? series.set(m[1]!, []).get(m[1]!)!).push({ n: Number(m[2]), photo: p });
  }
  for (const s of series.values()) s.sort((a, b) => a.n - b.n || a.photo.ts - b.photo.ts);

  /** The original of an edited copy ("IMG_2034-edited.jpg"). File numbers repeat, so it must be the only candidate. */
  const original = (p: Photo): Photo | null => {
    const { stem, copy } = stemOf(p.name);
    const found = copy ? (stems.get(stem) ?? []).filter((o) => o.id !== p.id) : [];
    return found.length === 1 ? found[0]! : null;
  };

  const dateClue = (p: Photo): Clue | null => {
    const named = dateFromName(p.name, now);
    if (named) {
      return { confidence: "sure", key: named.precise ? "name" : "name-day", ts: named.ts, gap: 0, evidence: [],
        reason: (cs) => `The file ${cs.length > 1 ? "names say" : "name says"} when.${named.precise ? "" : " There's no time of day in there, so I'd use noon."}` };
    }
    const orig = original(p);
    if (orig) return { confidence: "likely", key: "copy", ts: orig.ts, gap: 0, evidence: [{ photo: orig, note: "the original" }], reason: (cs) => cs.length > 1 ? "These are copies of photos that still have their date." : `This is a copy of ${orig.name}, which still has its date.` };
    const m = /^(.*?\D)(\d{3,6})$/.exec(stemOf(p.name).stem);
    const run = m && series.get(m[1]!);
    if (run) {
      const n = Number(m[2]);
      const i = run.findIndex((x) => x.n > n);
      const before = i < 0 ? run.at(-1)! : run[i - 1], after = i < 0 ? undefined : run[i];
      if (before && after && n - before.n <= 15 && after.n - n <= 15) {
        const span = after.photo.ts - before.photo.ts;
        if (span >= 0 && span <= DAY) {
          const ts = before.photo.ts + Math.round((span * (n - before.n)) / (after.n - before.n));
          return { confidence: "likely", key: `series|${m[1]}|${dayOf(ts)}`, ts, gap: 0, evidence: [{ photo: before.photo, note: before.photo.name }, { photo: after.photo, note: after.photo.name }],
            reason: () => `Numbered between ${before.photo.name} and ${after.photo.name}.` };
        }
      }
    }
    const folder = p.folder && dateFromFolder(p.folder);
    if (folder) {
      const inside = p.ts >= folder.from && p.ts < folder.to;
      return { confidence: folder.exact ? "likely" : "guess", key: `folder|${p.folder}`, ts: inside ? p.ts : folder.from + 12 * HOUR, gap: 0, evidence: [],
        reason: () => `It's in the folder “${p.folder!.split("/").slice(-2).join("/")}”.${folder.exact ? "" : " The day is a guess."}` };
    }
    const album = albums.get(p.id)?.find((a) => a.ts !== undefined);
    if (album) return { confidence: "guess", key: `album|${album.info.id}`, ts: album.ts!, gap: 0, evidence: [], reason: () => `The rest of the album “${album.info.name}” is from around then.` };
    return null;
  };

  const placeClue = (p: Photo): Clue | null => {
    const orig = original(p);
    if (orig?.place && (!trusted(p) || Math.abs(orig.ts - p.ts) <= DAY)) {
      return { confidence: "likely", key: `copy|${orig.place.label}`, place: orig.place, gap: 0, evidence: [{ photo: orig, note: "the original" }], reason: (cs) => cs.length > 1 ? `The originals are from ${orig.place!.label}.` : `The original, ${orig.name}, is from ${orig.place!.label}.` };
    }
    const time = trusted(p) ? placeFromTime(p, located) : null;
    const album = albums.get(p.id)?.find((a) => a.place);
    if (album && (!time || time.confidence === "guess")) {
      const { place, share } = album.place!;
      return { confidence: "likely", key: `album|${album.info.id}`, place, gap: 0, evidence: [], reason: () => `In the album “${album.info.name}”, ${share} are from here.` };
    }
    if (time && isChat(p.name)) {
      return { ...time, confidence: "guess", key: `chat|${time.key}`, reason: (cs) => `${time.reason(cs)} It came through a chat app though, so someone else may have taken it.` };
    }
    return time;
  };

  // ---- collect problems
  type Found = { photo: Photo; clue: Clue | null };
  const found: Record<"location" | "date", Found[]> = { location: [], date: [] };
  const missing: Record<Kind, number> = { location: 0, date: 0, caption: 0 };
  const years = new Map<number, YearStat>();
  let healthy = 0;

  for (let i = byTime.length - 1; i >= 0; i--) {
    const p = byTime[i]!;
    let ok = true;
    const problem = problems.get(p.id);
    if (problem && !dismissed("date", p.id)) {
      const clue = dateClue(p);
      // Clues that agree with the current day confirm it: nothing to fix.
      if (!(problem === "file" && clue && Math.abs(clue.ts! - p.ts) <= DAY)) {
        ok = false;
        if (!ignore("date", p.id)) { missing.date++; found.date.push({ photo: p, clue }); }
      }
    }
    const wantsPlace = !p.place && (opts.screenshots || !isScreenshot(p.name)) && (opts.chat !== false || !isChat(p.name));
    if (wantsPlace && !dismissed("location", p.id)) {
      ok = false;
      if (!ignore("location", p.id)) {
        const clue = placeClue(p);
        // Without a real date the best clue is missing. Ask for the date first; the place may follow from it.
        if (clue || !problem) { missing.location++; found.location.push({ photo: p, clue }); }
      }
    }
    if (ok) healthy++;
    if (problem === "impossible") continue; // 1980 is not a year to show in the chart
    const year = new Date(p.ts).getUTCFullYear();
    const y = years.get(year) ?? years.set(year, { year, total: 0, healthy: 0 }).get(year)!;
    y.total++;
    if (ok) y.healthy++;
  }

  // ---- group photos that share an answer
  const group = (kind: "location" | "date", list: Found[]): Group[] => {
    const open = new Map<string, Found[]>();
    const done: Found[][] = [];
    for (const f of list) {
      const key = f.clue ? `${f.clue.confidence}|${f.clue.key}` : `none|${dayOf(f.photo.ts)}`;
      const g = open.get(key);
      const last = g?.at(-1);
      const fits = g && last && g.length < MAX_GROUP && (kind === "date" || !f.clue || f.clue.key.startsWith("album") || f.clue.key.startsWith("copy")
        || (last.photo.ts - f.photo.ts <= 6 * HOUR && distanceKm(g[0]!.clue!.place!, f.clue.place!) <= 10));
      if (fits) g.push(f);
      else {
        const fresh = [f];
        open.set(key, fresh);
        done.push(fresh);
      }
    }
    return done.map((fs) => {
      const clues = fs.map((f) => f.clue).filter((c): c is Clue => !!c);
      // Newest first in the list, so the earliest photo's "before" and the latest photo's "after" frame the group.
      const evidence = [...(clues.at(-1)?.evidence ?? []).slice(0, 1), ...(clues[0]?.evidence ?? []).slice(-1)];
      return {
        id: `${kind}:${fs[0]!.photo.id}`, kind, confidence: clues[0]?.confidence ?? "none",
        items: fs.map(({ photo, clue }) => ({ photo, place: clue?.place, ts: clue?.ts })),
        reason: clues[0]?.reason(clues) ?? (kind === "location" ? "No photos with a place around this time." : "This looks like the date of the file, not of the photo."),
        evidence: evidence.filter((e, i) => evidence.findIndex((x) => x.photo.id === e.photo.id) === i),
      };
    }).sort((a, b) => RANK[a.confidence] - RANK[b.confidence] || b.items.length - a.items.length || b.items[0]!.photo.ts - a.items[0]!.photo.ts);
  };

  const captions: Group[] = [];
  if (opts.captions !== false) {
    for (let i = byTime.length - 1; i >= 0; i--) {
      const p = byTime[i]!;
      if (!p.favorite || p.hasCaption || dismissed("caption", p.id) || ignore("caption", p.id)) continue;
      missing.caption++;
      const caption = suggestCaption(p, trusted(p));
      captions.push({ id: `caption:${p.id}`, kind: "caption", confidence: caption ? "guess" : "none", items: [{ photo: p, caption }], evidence: [],
        reason: caption ? "Put together from the people, place and date. Make it yours!" : "One of your favorites, still without a caption." });
    }
    captions.sort((a, b) => RANK[a.confidence] - RANK[b.confidence]);
  }

  return {
    groups: { location: group("location", found.location), date: group("date", found.date), caption: captions },
    total: photos.length, healthy, missing, years: [...years.values()].sort((a, b) => a.year - b.year),
  };
}

export function suggestCaption(p: Photo, datedOk: boolean): string | undefined {
  const who = p.people.length > 3 ? `${p.people.slice(0, 2).join(", ")} and friends`
    : p.people.length > 1 ? `${p.people.slice(0, -1).join(", ")} and ${p.people.at(-1)}` : p.people[0];
  const where = p.place && !/^-?\d/.test(p.place.label) ? p.place.label.split(",")[0] : undefined;
  if (!who && !where) return undefined;
  const when = datedOk ? new Date(p.ts).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }) : undefined;
  return [who && where ? `${who} in ${where}` : (who ?? where), when].filter(Boolean).join(", ");
}

/** Moves a group to a new start, keeping the time between the photos. */
export function shiftTo(items: Item[], start: number): Item[] {
  const first = Math.min(...items.map((i) => i.ts ?? i.photo.ts));
  return items.map((i) => ({ ...i, ts: start + ((i.ts ?? i.photo.ts) - first) }));
}
