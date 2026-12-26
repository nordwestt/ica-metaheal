/** What goes on the cards: merges certain groups into fewer cards, orders them, and finds places to offer. Pure. */
import { dateProblem, duration, type Analysis, type Evidence, type Group, type Item, type Kind, type Photo, type Place } from "./heal.ts";

export type Deck = Kind | "mix";
/** Cards in a round: short enough to finish while waiting for the kettle. */
export const ROUND = 10;

const DAY = 86_400_000;
const MAX_CARD = 40;

const times = (g: { items: Item[] }) => g.items.map((i) => i.photo.ts);

/**
 * Merges certain places: the same town within a few weeks is one question, not one per outing. Every photo keeps the
 * place its own neighbours gave it, so a merged card is exactly as certain as the groups it is made of.
 */
export function merge(groups: Group[]): Group[] {
  const out: Group[] = [];
  const open = new Map<string, Group[]>();
  const close = (gs: Group[]) => {
    if (gs.length === 1) return out.push(gs[0]!);
    const evidence: Evidence[] = [];
    for (const g of gs) for (const e of g.evidence.slice(0, 1)) if (evidence.length < 4 && !evidence.some((x) => x.photo.id === e.photo.id)) evidence.push(e);
    out.push({ ...gs[0]!, items: gs.flatMap((g) => g.items), evidence, reason: `Each time, your other photos from around then are from ${gs[0]!.items[0]!.place!.label}.` });
  };
  const places = groups.filter((g) => g.kind === "location" && g.confidence === "sure").sort((a, b) => Math.max(...times(b)) - Math.max(...times(a)));
  for (const g of places) {
    const label = g.items[0]!.place!.label;
    const run = open.get(label);
    if (run) {
      const all = run.flatMap(times), newest = Math.max(...times(g));
      const near = Math.min(...all) - newest <= 7 * DAY && Math.max(...all) - Math.min(...times(g)) <= 31 * DAY;
      if (near && all.length + g.items.length <= MAX_CARD) { run.push(g); continue; }
      close(run);
    }
    open.set(label, [g]);
  }
  for (const run of open.values()) close(run);
  return [...out, ...groups.filter((g) => !places.includes(g))].sort((a, b) => b.items.length - a.items.length || Math.max(...times(b)) - Math.max(...times(a)));
}

/** Everything Metaheal is sure about, as few cards as possible. */
export const certain = (a: Analysis): Group[] => merge([...a.groups.date, ...a.groups.location].filter((g) => g.confidence === "sure"));

/** The cards of a deck, best first. The mix has everything with a good answer. Skipped cards go to the back. */
export function cardsOf(a: Analysis, deck: Deck, skipped: (kind: Kind, id: string) => boolean = () => false): Group[] {
  const rest = (gs: Group[]) => gs.filter((g) => g.confidence !== "sure");
  const cards = deck === "mix"
    ? [...certain(a), ...[...a.groups.date, ...a.groups.location].filter((g) => g.confidence === "likely").sort((x, y) => y.items.length - x.items.length)]
    : deck === "location" ? [...merge(a.groups.location.filter((g) => g.confidence === "sure")), ...rest(a.groups.location)]
    : a.groups[deck];
  const later = (g: Group) => g.items.some((i) => skipped(g.kind, i.photo.id));
  return [...cards.filter((g) => !later(g)), ...cards.filter(later)];
}

export interface Pick { place: Place; note: string }
/**
 * Places worth offering for a card, however weak: the last known place before and after it, and what was picked just
 * now. Good enough for a one-key answer from someone who was there, not for a suggestion.
 */
export function picksFor(g: Group, photos: Iterable<Photo>, recent: Place[], now = Date.now()): Pick[] {
  const out: Pick[] = [];
  const add = (place: Place | undefined | null, note: string) => {
    if (place && place.label !== g.items[0]!.place?.label && !out.some((p) => p.place.label === place.label)) out.push({ place, note });
  };
  const dated = g.items.filter((i) => !dateProblem(i.photo, now)).map((i) => i.photo.ts);
  if (dated.length) {
    const from = Math.min(...dated), to = Math.max(...dated);
    let before: Photo | undefined, after: Photo | undefined;
    for (const p of photos) {
      if (!p.place) continue;
      if (p.ts <= from ? before && p.ts <= before.ts : p.ts < to || (after && p.ts >= after.ts)) continue;
      if (dateProblem(p, now)) continue;
      if (p.ts <= from) before = p; else after = p;
    }
    const near = [before && { p: before, gap: from - before.ts, word: "before" }, after && { p: after, gap: after.ts - to, word: "after" }].filter((x) => !!x).sort((a, b) => a.gap - b.gap);
    // Months away says little: better no offer than a silly one.
    for (const n of near) if (n.gap <= 60 * DAY) add(n.p.place, `${duration(n.gap)} ${n.word}`);
  }
  for (const e of g.evidence) add(e.photo.place, e.note);
  for (const r of recent) add(r, "picked before");
  return out.slice(0, 4);
}
