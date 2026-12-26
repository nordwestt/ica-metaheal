import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, dateFromFolder, dateFromName, dateProblem, shiftTo, stemOf, suggestCaption, toIso, toPhoto, type Photo } from "./heal.ts";

const NOW = Date.UTC(2026, 11, 1);
const ROME = { lat: 41.8919, lng: 12.5113, label: "Rome, Italy" };
const FLORENCE = { lat: 43.7792, lng: 11.2463, label: "Florence, Italy" };
const at = (s: string) => Date.parse(s + "Z");
let n = 0;
const photo = (when: string, over: Partial<Photo> = {}): Photo => ({
  id: `p${++n}`, name: `DSC_${n}x.jpg`, folder: null, video: false, ts: at(when), taken: at(when), mtime: at(when) + 5 * 86_400_000,
  camera: "Fujifilm X100V", zone: null, place: null, hasCaption: false, favorite: false, people: [], ...over,
});
/** A photo without EXIF: Immich gave it the file's date. */
const bare = (when: string, name: string, over: Partial<Photo> = {}) => photo(when, { name, camera: null, mtime: at(when), ...over });
const run = (photos: Photo[], opts = {}) => analyze(photos, { now: NOW, ...opts });

test("dates in file names", () => {
  const d = (name: string) => { const r = dateFromName(name, NOW); return r && [new Date(r.ts).toISOString().slice(0, 19), r.precise]; };
  assert.deepEqual(d("IMG_20190704_123456.jpg"), ["2019-07-04T12:34:56", true]);
  assert.deepEqual(d("PXL_20210512_123456789.jpg"), ["2021-05-12T12:34:56", true]);
  assert.deepEqual(d("20190704123456.jpg"), ["2019-07-04T12:34:56", true]);
  assert.deepEqual(d("2019-07-04 12.34.56.jpg"), ["2019-07-04T12:34:56", true]);
  assert.deepEqual(d("WhatsApp Image 2019-07-04 at 12.34.56.jpeg"), ["2019-07-04T12:34:56", true]);
  assert.deepEqual(d("IMG-20190704-WA0012.jpg"), ["2019-07-04T12:00:12", false]);
  assert.equal(dateFromName("FB_IMG_1562245200000.jpg", NOW)!.precise, true);
  for (const name of ["IMG_2034.jpg", "20190231_101010.jpg", "DSC20991301.jpg", "201907041234567890123.jpg", "2031-01-01.jpg", "holiday.jpg"]) assert.equal(d(name), null, name);
});

test("dates in folders", () => {
  assert.equal(dateFromFolder("/photos/2014-07-12 Skagen")!.from, Date.UTC(2014, 6, 12));
  assert.deepEqual(dateFromFolder("/photos/2014/07"), { from: Date.UTC(2014, 6, 1), to: Date.UTC(2014, 7, 1), exact: false });
  assert.equal(dateFromFolder("/photos/2014/Skagen"), null);
});

test("edited copies share a stem with their original", () => {
  assert.deepEqual(stemOf("IMG_2034-edited (1).jpg"), { stem: "img_2034", copy: true });
  assert.deepEqual(stemOf("IMG_2034.HEIC"), { stem: "img_2034", copy: false });
});

test("ISO strings keep the clock time", () => {
  assert.equal(toIso(at("2019-07-04T12:30:00"), 120), "2019-07-04T12:30:00+02:00");
  assert.equal(toIso(at("2019-07-04T12:30:00"), -210), "2019-07-04T12:30:00-03:30");
});

test("toPhoto uses the new date while Immich's background job is still running", () => {
  const p = toPhoto({ id: "a", type: "IMAGE", originalFileName: "a.jpg", isFavorite: false, thumbhash: null,
    fileCreatedAt: "2024-01-01T10:00:00Z", localDateTime: "2024-01-01T12:00:00Z", exifInfo: { dateTimeOriginal: "2019-07-04T10:00:00Z" } });
  assert.equal(p.ts, at("2019-07-04T12:00:00"));
});

test("a missing date is recognised by its shape", () => {
  assert.equal(dateProblem(bare("2024-01-01T10:00:00", "x.jpg"), NOW), "file");
  assert.equal(dateProblem(photo("2024-01-01T10:00:00", { mtime: at("2024-01-01T10:00:00") }), NOW), null, "has a camera");
  assert.equal(dateProblem(bare("2024-01-01T10:00:00", "x.jpg", { zone: "UTC+1" }), NOW), null, "date was set by hand");
  assert.equal(dateProblem(photo("1980-01-01T00:03:00"), NOW), "impossible");
  assert.equal(dateProblem(photo("2031-01-01T00:03:00"), NOW), "impossible");
});

test("place: photos between two from the same spot are sure and share one card", () => {
  const g = run([photo("2023-05-01T10:00:00", { place: ROME }), photo("2023-05-01T10:20:00"), photo("2023-05-01T10:25:00"), photo("2023-05-01T11:00:00", { place: ROME })]).groups.location;
  assert.equal(g.length, 1);
  assert.equal(g[0]!.confidence, "sure");
  assert.equal(g[0]!.items.length, 2);
  assert.equal(g[0]!.items[0]!.place!.label, "Rome, Italy");
  assert.deepEqual(g[0]!.evidence.map((e) => e.note), ["20 min earlier", "35 min later"]);
});

test("place: on the move is less certain, and far away in time says nothing", () => {
  const moving = run([photo("2023-05-01T10:00:00", { place: ROME }), photo("2023-05-01T10:40:00"), photo("2023-05-01T11:30:00", { place: FLORENCE })]).groups.location[0]!;
  assert.equal(moving.confidence, "likely");
  const far = run([photo("2023-05-01T10:00:00", { place: ROME }), photo("2023-07-01T10:00:00")]).groups.location[0]!;
  assert.equal(far.confidence, "none");
  assert.equal(far.items[0]!.place, undefined);
});

test("place: a day spent in several cities is only a guess", () => {
  const g = run([photo("2023-05-01T08:00:00", { place: ROME }), photo("2023-05-01T14:00:00"), photo("2023-05-01T21:00:00", { place: FLORENCE })]).groups.location[0]!;
  assert.equal(g.confidence, "guess");
});

test("place: untrusted dates are neither evidence nor matched by time", () => {
  const r = run([bare("2024-01-01T10:00:00", "scan.jpg", { place: ROME }), photo("2024-01-01T10:05:00")]);
  assert.equal(r.groups.location[0]!.confidence, "none");
  const waiting = run([photo("2024-01-01T10:00:00", { place: ROME }), bare("2024-01-01T10:05:00", "scan.jpg")]);
  assert.equal(waiting.groups.location.length, 0, "asks for the date first");
  assert.equal(waiting.groups.date.length, 1);
});

test("place: chat photos are never better than a guess; screenshots are left alone", () => {
  const photos = [photo("2023-05-01T10:00:00", { place: ROME }), bare("2023-05-01T10:05:00", "IMG-20230501-WA0001.jpg"), photo("2023-05-01T10:06:00", { name: "Screenshot_1.png" }), photo("2023-05-01T10:10:00", { place: ROME })];
  const g = run(photos).groups.location;
  assert.deepEqual(g.map((x) => [x.confidence, x.items.length]), [["guess", 1]]);
  assert.equal(run(photos, { chat: false }).groups.location.length, 0);
  assert.equal(run(photos, { screenshots: true }).groups.location.length, 2);
});

test("place: an album in one place helps photos without neighbours", () => {
  const inRome = [1, 2, 3].map((d) => photo(`2015-05-0${d}T10:00:00`, { place: ROME }));
  const scan = photo("2019-01-01T10:00:00");
  const albums = [{ id: "a", name: "Rome 2015", members: [...inRome, scan].map((p) => p.id) }];
  const g = run([...inRome, scan], { albums }).groups.location[0]!;
  assert.equal(g.confidence, "likely");
  assert.match(g.reason, /Rome 2015.*3 of the 3/);
});

test("date: the file name wins, and a matching name confirms the date", () => {
  const wrong = bare("2024-03-01T10:00:00", "IMG_20190704_123456.jpg");
  const right = bare("2019-07-04T14:00:00", "IMG-20190704-WA0003.jpg");
  const r = run([wrong, right]);
  assert.equal(r.groups.date.length, 1);
  assert.equal(r.groups.date[0]!.confidence, "sure");
  assert.equal(r.groups.date[0]!.items[0]!.ts, at("2019-07-04T12:34:56"));
  assert.equal(r.missing.date, 1);
});

test("date: copies, numbered neighbours, folders and albums", () => {
  const orig = photo("2018-06-01T10:00:00", { name: "IMG_0100.jpg" });
  const next = photo("2018-06-01T12:00:00", { name: "IMG_0102.jpg" });
  const between = bare("2024-03-01T10:00:00", "IMG_0101.jpg");
  const copy = bare("2024-03-02T10:00:00", "IMG_0100-edited.jpg");
  const folder = bare("2024-03-03T10:00:00", "scan1.jpg", { folder: "/photos/2014-07-12 Skagen" });
  const clueless = bare("2024-03-04T10:00:00", "scan2.jpg");
  const by = new Map(run([orig, next, between, copy, folder, clueless]).groups.date.map((g) => [g.items[0]!.photo.id, g]));
  assert.equal(by.get(between.id)!.items[0]!.ts, at("2018-06-01T11:00:00"));
  assert.equal(by.get(copy.id)!.items[0]!.ts, orig.ts);
  assert.equal(by.get(folder.id)!.items[0]!.ts, at("2014-07-12T12:00:00"));
  assert.equal(by.get(clueless.id)!.confidence, "none");
});

test("date: a repeated file number is not a match", () => {
  const a = photo("2018-06-01T10:00:00", { name: "IMG_0100.jpg" }), b = photo("2021-06-01T10:00:00", { name: "IMG_0100.jpg" });
  assert.equal(run([a, b, bare("2024-03-02T10:00:00", "IMG_0100-edited.jpg")]).groups.date[0]!.confidence, "none");
});

test("score counts dismissed problems as healthy; ignored ones only leave the queue", () => {
  const p = photo("2023-05-01T10:00:00"), q = photo("2023-05-01T10:01:00", { place: ROME });
  assert.deepEqual([run([p, q]).healthy, run([p, q]).total], [1, 2]);
  assert.equal(run([p, q], { dismissed: (k: string, id: string) => k === "location" && id === p.id }).healthy, 2);
  const busy = run([p, q], { ignore: () => true });
  assert.deepEqual([busy.healthy, busy.groups.location.length], [1, 0]);
});

test("captions", () => {
  const p = photo("2019-07-01T10:00:00", { place: ROME, people: ["Mia", "Lars"], favorite: true });
  assert.match(suggestCaption(p, true)!, /^Mia and Lars in Rome, .*2019/);
  assert.equal(suggestCaption(p, false), "Mia and Lars in Rome");
  assert.equal(run([p, photo("2019-07-01T10:00:00")]).groups.caption.length, 1);
});

test("shiftTo keeps the time between photos", () => {
  const items = [photo("2024-01-01T10:10:00"), photo("2024-01-01T10:00:00")].map((photo) => ({ photo }));
  assert.deepEqual(shiftTo(items, 0).map((i) => i.ts), [600_000, 0]);
});

test("100,000 photos are analysed quickly", () => {
  const many = Array.from({ length: 100_000 }, (_, i) => photo("2010-01-01T00:00:00", { ts: Date.UTC(2010, 0, 1) + i * 5_000_000, place: i % 3 ? ROME : null }));
  const t = performance.now();
  assert.equal(run(many).total, 100_000);
  assert.ok(performance.now() - t < 5000, `took ${performance.now() - t} ms`);
});
