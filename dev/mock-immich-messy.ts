/**
 * Dev-only: ICA's mock Immich with a library that needs healing. Every kind of clue Metaheal knows appears at least
 * once. Needs the ICA repository checked out next to this one.
 *
 *   PORT=2283 node dev/mock-immich-messy.ts      # admin@example.com / admin
 */
import http from "node:http";
import { createMockImmich, PLACES, type MockAsset, type MockExif } from "../../immich-community-apps/dev/mock-immich/server.ts";

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const assets: MockAsset[] = [];
const scenes = new Map<string, string>();
const uuid = () => `00000000-0000-4000-a000-${(assets.length + 1).toString(16).padStart(12, "0")}`;

type Extra = { name?: string; city?: string; exif?: MockExif; desc?: string; scene?: string; fav?: boolean; people?: string[]; bare?: boolean; type?: string; owner?: string; folder?: string };
let serial = 1200;
function add(t: number, x: Extra = {}): MockAsset {
  const place = PLACES.find((p) => p.name === x.city);
  const iso = new Date(t).toISOString();
  const name = x.name ?? `IMG_${serial++}.jpg`;
  const a: MockAsset = {
    id: uuid(), type: x.type ?? "IMAGE", originalFileName: name, fileCreatedAt: iso, localDateTime: iso, isFavorite: !!x.fav, thumbhash: null,
    // Without EXIF, Immich uses the file's date; with EXIF, the file was copied some days later.
    fileModifiedAt: x.bare ? iso : new Date(t + 9 * DAY).toISOString(),
    exifInfo: {
      make: x.bare ? null : "Google", model: x.bare ? null : "Pixel 7", timeZone: null, description: x.desc ?? null,
      latitude: place ? place.latitude + (rnd() - 0.5) / 100 : null, longitude: place ? place.longitude + (rnd() - 0.5) / 100 : null,
      city: place?.name ?? null, state: place?.admin1name ?? null, country: place?.country ?? null, ...x.exif,
    },
    people: (x.people ?? []).map((n) => ({ id: n, name: n })),
    ...(x.owner ? { ownerId: x.owner } : {}), ...(x.folder ? { libraryId: "lib", originalPath: `${x.folder}/${name}` } : {}),
    _desc: x.desc ?? name,
  };
  assets.push(a);
  scenes.set(a.id, x.scene ?? "🏞️");
  return a;
}
const camera: MockExif = { make: "Fujifilm", model: "X100V" };

// Everyday life: a healthy backdrop from 2014 to 2026.
const HOME = ["🏠", "🚲", "🌳", "☕", "🐈", "🎈", "🌧️", "🍝"];
for (let y = 2014; y <= 2026; y++) for (let i = 0; i < 14 + (y - 2014) * 3; i++) {
  const t = Date.UTC(y, 0, 5) + rnd() * 330 * DAY;
  add(t, { city: rnd() < 0.8 ? "Copenhagen" : "Aarhus", scene: HOME[Math.floor(rnd() * HOME.length)] });
}
// Rome: a phone with GPS and a camera without.
const rome = Date.UTC(2023, 4, 12, 9);
const inRome: MockAsset[] = [];
for (let d = 0; d < 4; d++) for (let i = 0; i < 7; i++) {
  inRome.push(add(rome + d * DAY + i * 70 * MIN, { city: "Rome", scene: ["🏛️", "🍕", "⛲", "🍦"][i % 4], fav: d === 1 && i === 2, people: d === 1 && i === 2 ? ["Mia", "Lars"] : [] }));
  if (i % 2) for (let k = 0; k < 3; k++) add(rome + d * DAY + i * 70 * MIN + (k + 2) * 4 * MIN, { name: `DSCF${3000 + d * 100 + i * 10 + k}.JPG`, exif: camera, scene: ["🏛️", "🌇", "🛵"][k] });
}
// The camera on the train from Rome to Florence.
const train = Date.UTC(2023, 4, 16, 10);
add(train, { city: "Rome", scene: "🚉" });
add(train + 35 * MIN, { name: "DSCF3501.JPG", exif: camera, scene: "🚄" });
add(train + 80 * MIN, { city: "Florence", scene: "🌉" });
add(train + 7 * HOUR, { name: "DSCF3502.JPG", exif: camera, scene: "🌇" });
// Summer in Skagen, only a phone photo the days around.
const skagen = Date.UTC(2021, 6, 9, 12);
add(skagen, { city: "Skagen", scene: "⛱️", fav: true });
for (let k = 0; k < 6; k++) add(skagen + DAY + 2 * HOUR + k * 9 * MIN, { name: `DSCF${1100 + k}.JPG`, exif: camera, scene: "🌊" });
add(skagen + 2 * DAY + 6 * HOUR, { city: "Skagen", scene: "🐟" });
// Nobody knows where this was.
for (let k = 0; k < 4; k++) add(Date.UTC(2013, 7, 3, 14, k * 11), { name: `DSCN0${40 + k}.JPG`, exif: { make: "Nikon", model: "E3100" }, scene: "🎪" });
// Restored from a backup in 2024: dates lost, but the names still know.
const backup = Date.UTC(2024, 2, 2, 20);
for (let k = 0; k < 14; k++) add(backup + k * 1000, { bare: true, name: `IMG_${new Date(Date.UTC(2017, 5, 1 + k * 2, 15, k)).toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "_")}.jpg`, scene: "🌻" });
for (let k = 0; k < 9; k++) add(backup + MIN + k * 1000, { bare: true, name: `IMG-201812${10 + k}-WA00${10 + k}.jpg`, scene: "🎄" });
// An edited copy, a stripped file in a series, a dated folder, and scans without any clue.
const party = Date.UTC(2020, 1, 8, 19);
add(party, { name: "PARTY_0100.jpg", city: "Aarhus", scene: "🎂" });
add(backup + 2 * MIN, { bare: true, name: "PARTY_0101.jpg", scene: "🥳" });
add(party + 40 * MIN, { name: "PARTY_0102.jpg", city: "Aarhus", scene: "🎁" });
add(backup + 3 * MIN, { bare: true, name: "PARTY_0100-edited.jpg", scene: "🎂" });
for (let k = 0; k < 5; k++) add(backup + 4 * MIN + k * 1000, { bare: true, name: `scan${k}.jpg`, folder: "/photos/2009-08-14 Oslo with grandma", scene: "🗻" });
for (let k = 0; k < 3; k++) add(backup + 6 * HOUR + k * 1000, { bare: true, name: `old photo ${k + 1}.png`, scene: "📷" });
add(Date.UTC(1980, 0, 1, 0, 4), { name: "P1010001.JPG", exif: { make: "Panasonic", model: "DMC-FZ7" }, scene: "🦌" });
// Things that must be left alone: screenshots, archived photos and a partner's photos.
add(rome + 2 * HOUR, { bare: true, name: "Screenshot_20230512-110000.png", scene: "📱" });
Object.assign(add(rome + 3 * HOUR, { name: "archived.jpg" }), { visibility: "archive" });
add(rome + 4 * HOUR, { name: "partner.jpg", owner: "00000000-0000-4000-8000-000000000002" });
// A video from the trip and a chat photo.
add(rome + 5 * HOUR + 3 * MIN, { name: "DSCF3900.MOV", type: "VIDEO", exif: camera, scene: "🎬" });
add(rome + DAY + 30 * MIN, { bare: true, name: "IMG-20230513-WA0004.jpg", scene: "🍝" });
const albumOnly = add(Date.UTC(2023, 7, 20, 10), { name: "DSCF9001.JPG", exif: camera, scene: "🏛️", fav: true });

// More outings with the camera, so there is enough for a second round.
["Oslo", "Paris", "Skagen", "Florence", "Aarhus", "Oslo", "Paris", "Skagen", "Florence", "Aarhus"].forEach((city, i) => {
  const t = Date.UTC(2015 + i, 8, 3 + i, 11);
  add(t, { city, scene: "🗺️" });
  for (let k = 0; k < 3 + (i % 3); k++) add(t + (k + 1) * 9 * MIN, { name: `DSCF${5000 + i * 10 + k}.JPG`, exif: camera, scene: ["🚤", "🥐", "🌲", "🎨", "🎡"][i % 5] });
  add(t + 70 * MIN, { city, scene: "🗺️" });
});

const mock = createMockImmich({ assets, metadataJobMs: 1500 });
mock.albums.push({ id: crypto.randomUUID(), albumName: "Roman holiday", description: "", ownerId: mock.users[0]!.id, assetIds: [...inRome, albumOnly].map((a) => a.id), createdAt: "2023-06-01T10:00:00.000Z", albumUsers: [] });

// Nicer thumbnails than text on a colour. Everything else is the upstream mock.
const upstream = mock.server.listeners("request")[0] as http.RequestListener;
mock.server.removeAllListeners("request");
mock.server.on("request", (req, res) => {
  const id = /^\/api\/assets\/([^/]+)\/thumbnail/.exec(req.url ?? "")?.[1];
  if (!id || !scenes.has(id)) return upstream(req, res);
  const hue = (parseInt(id.slice(-6), 16) * 47) % 360;
  res.writeHead(200, { "content-type": "image/svg+xml" });
  res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" width="640" height="480"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${hue},60%,78%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},45%,48%)"/></linearGradient></defs><rect width="640" height="480" fill="url(#g)"/><text x="320" y="310" font-size="190" text-anchor="middle">${scenes.get(id)}</text></svg>`);
});

const port = Number(process.env.PORT ?? 2283);
mock.server.listen(port, () => console.log(`Mock Immich with a messy library (${assets.length} photos) on http://localhost:${port}  (admin@example.com / admin)`));
