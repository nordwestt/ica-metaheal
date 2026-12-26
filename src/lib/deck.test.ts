import { test } from "node:test";
import assert from "node:assert/strict";
import { cardsOf, certain, merge, picksFor } from "./deck.ts";
import { analyze, type Confidence, type Group, type Photo, type Place } from "./heal.ts";

const NOW = Date.UTC(2026, 11, 1);
const ROME = { lat: 41.8919, lng: 12.5113, label: "Rome, Italy" };
const FLORENCE = { lat: 43.7792, lng: 11.2463, label: "Florence, Italy" };
const at = (s: string) => Date.parse(s + "Z");
let n = 0;
const photo = (when: string, over: Partial<Photo> = {}): Photo => ({
  id: `p${++n}`, name: `DSC_${n}x.jpg`, folder: null, video: false, ts: at(when), taken: at(when), mtime: at(when) + 5 * 86_400_000,
  camera: "Fujifilm X100V", zone: null, place: null, hasCaption: false, favorite: false, people: [], ...over,
});
const group = (when: string, place: Place, count = 2, confidence: Confidence = "sure"): Group => {
  const items = Array.from({ length: count }, () => ({ photo: photo(when), place }));
  return { id: `location:${items[0]!.photo.id}`, kind: "location", confidence, items, reason: "one", evidence: [{ photo: photo(when, { place }), note: "5 min later" }] };
};
const sizes = (gs: Group[]) => gs.map((g) => `${g.items[0]!.place!.label.split(",")[0]} ${g.items.length}`);

test("the same town within a few weeks is one card, even with a trip in between", () => {
  const gs = merge([group("2023-05-12T10:00:00", ROME), group("2023-05-13T10:00:00", FLORENCE), group("2023-05-15T10:00:00", ROME, 3)]);
  assert.deepEqual(sizes(gs), ["Rome 5", "Florence 2"]);
  assert.match(gs[0]!.reason, /Each time/);
  assert.equal(gs[0]!.evidence.length, 2);
  assert.equal(gs[1]!.reason, "one");
});

test("cards stay apart when far in time, large, or not certain", () => {
  assert.equal(merge([group("2023-05-01T10:00:00", ROME), group("2023-05-12T10:00:00", ROME)]).length, 2);
  assert.equal(merge([group("2023-05-01T10:00:00", ROME, 30), group("2023-05-02T10:00:00", ROME, 30)]).length, 2);
  assert.equal(merge([group("2023-05-01T10:00:00", ROME), group("2023-05-02T10:00:00", ROME, 2, "likely")]).length, 2);
  const weekly = Array.from({ length: 10 }, (_, i) => group(new Date(at("2023-01-01T10:00:00") + i * 6 * 86_400_000).toISOString().slice(0, 19), ROME));
  assert.ok(merge(weekly).every((g) => { const t = g.items.map((i) => i.photo.ts); return Math.max(...t) - Math.min(...t) <= 31 * 86_400_000; }));
});

test("no photo is lost or doubled, and each keeps its own place", () => {
  const photos: Photo[] = [];
  for (let d = 0; d < 60; d++) {
    const day = new Date(at("2023-01-01T00:00:00") + d * 86_400_000).toISOString().slice(0, 10), place = d % 9 < 5 ? ROME : FLORENCE;
    photos.push(photo(`${day}T10:00:00`, { place }), photo(`${day}T10:10:00`), photo(`${day}T10:20:00`), photo(`${day}T10:30:00`, { place }));
  }
  const a = analyze(photos, { now: NOW });
  const plain = a.groups.location.filter((g) => g.confidence === "sure"), cards = certain(a);
  const flat = (gs: Group[]) => gs.flatMap((g) => g.items.map((i) => `${i.photo.id}=${i.place!.label}`)).sort();
  assert.deepEqual(flat(cards), flat(plain));
  assert.ok(cards.length * 5 <= plain.length, `${plain.length} groups became ${cards.length} cards`);
  for (const c of cards) assert.equal(new Set(c.items.map((i) => i.place!.label)).size, 1);
});

test("the mix has only good answers, and skipped cards come last", () => {
  const a = analyze([], { now: NOW });
  const big = group("2023-05-01T10:00:00", ROME, 9), small = group("2023-05-01T10:00:00", FLORENCE, 2), maybe = group("2022-05-01T10:00:00", ROME, 20, "likely"), wild = group("2021-05-01T10:00:00", ROME, 20, "guess");
  a.groups.location = [big, small, maybe, wild];
  assert.deepEqual(cardsOf(a, "mix"), [big, small, maybe]);
  assert.deepEqual(cardsOf(a, "mix", (_, id) => id === big.items[3]!.photo.id), [small, maybe, big]);
  assert.equal(cardsOf(a, "location").length, 4);
});

test("quick picks: nearest known places, then recent ones, never the current answer", () => {
  const PARIS = { lat: 48.85, lng: 2.35, label: "Paris, France" };
  const lib = [photo("2023-05-01T10:00:00", { place: PARIS }), photo("2023-05-08T10:00:00", { place: ROME }), photo("2023-05-11T10:00:00", { place: FLORENCE })];
  const g = group("2023-05-10T10:00:00", ROME);
  const none: Group = { ...g, confidence: "none", evidence: [], items: g.items.map(({ photo }) => ({ photo })) };
  assert.deepEqual(picksFor(none, lib, [ROME, PARIS], NOW).map((p) => p.place.label), ["Florence, Italy", "Rome, Italy", "Paris, France"]);
  assert.deepEqual(picksFor(g, lib, [], NOW).map((p) => p.place.label), ["Florence, Italy"]);
  assert.match(picksFor(none, lib, [], NOW)[0]!.note, /after$/);
});
