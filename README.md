# Metaheal ✚

An [Immich Community App](https://github.com/nordwestt/immich-community-apps) that finds photos and videos with a missing place, a doubtful date or no caption, works out the answer from the rest of your library, and lets you fix them with one tap.

- **Checkup**: a health score for your library, what's missing per year, and how many problems already have a suggestion. You can start while the scan is still running.
- **Quick rounds**: ten cards at a time, from everything Metaheal has a good answer for. Swipe right (or <kbd>→</kbd>) to heal, left (or <kbd>←</kbd>) to skip. Photos from the same town within a few weeks share one card. After each round you see what you healed, which years are now complete, and can stop or go on. Skipped cards come back last.
- **One question at a time**: "Were these 10 photos taken in Rome?" Photos from the same moment share a card. Each card says *why* it suggests something, shows the photos it's based on, and how sure it is. Untick photos that don't belong, pick another place or date, skip, or tell it to leave the photo as is. For places, the nearest known ones are one key away.
- **Review**: everything it's pretty sure about in one list, healed group by group or all in one go. Tap a photo to see it large, next to the photos the suggestion is based on, or tap **+x** to see the whole group. Untick a photo or a whole group to leave it out.
- **Undo and History**: every fix waits 6 seconds before it's sent. Later, History can put dates back, remove captions and change places.
- **Keyboard**: <kbd>→</kbd> or <kbd>Enter</kbd> heal, <kbd>←</kbd> or <kbd>S</kbd> skip, <kbd>1</kbd>–<kbd>4</kbd> pick an offered place, <kbd>E</kbd> edit, <kbd>Space</kbd> see the photos large, <kbd>U</kbd> undo or go back.

## Where suggestions come from

| Problem | Clue | How sure |
|---|---|---|
| No place | Photos within 6 hours before *and* after, in the same spot; or one within 45 minutes | Pretty sure |
| | Same day, all in one area; the days before and after in one place; at least 80% of an album in one area; the original of an edited copy | Likely |
| | The nearest photo is up to 14 hours away, or you moved around that day; any photo from a chat app | Just a guess |
| Doubtful date | The file name: `IMG_20190704_123456`, `IMG-20190704-WA0012`, `Screenshot 2021-…`, `FB_IMG_<epoch>` | Pretty sure |
| | The original of an edited copy; numbered between two photos of the same day; a dated folder (external libraries) | Likely |
| | The rest of the album; a folder that only names the month | Just a guess |
| No caption (favorites only) | People, place and month: "Mia and Lars in Rome, May 2023" | Just a guess |

Screenshots aren't asked about, and photos shared by a partner are never touched: only their owner can change them. Archived and locked photos are left out.

## What Immich can and can't do

Checked against the source of Immich v3.4.2:

- **A missing date is invisible.** Immich then uses the file's own date and doesn't mark it. Metaheal recognises it by its shape: no camera, no time zone, and exactly the file's modified time. Dates like 1 January 1980 and dates in the future count too. A photo whose real date happens to look like that can be dismissed with *Leave as is*.
- **There's no search for "no location"**, so the app reads the whole library, 1,000 photos at a time, and keeps it in memory. It reads it again each time you open the app.
- **A location can't be cleared**, only changed. That's why Undo happens before anything is sent.
- **Times are compared by the clock**, not by the real instant. Immich stores cameras without a time zone as if their local time were UTC. A camera whose clock was never adjusted on a trip will be off by that difference.
- Place names and timeline positions update a few seconds after a fix, from Immich's background job. Immich writes changes to an `.xmp` file next to the original, not into the photo.

## Permissions

`asset.read` (search, place lookup), `asset.view` (thumbnails), `asset.update` (dates, places, captions), `album.read` (albums as clues). It can't delete anything, and has no network access.

## Develop

```bash
pnpm install
pnpm mock      # a mock Immich with a messy library, on :2283 (admin@example.com / admin)
pnpm dev       # Vite on :5177; register it in ICA → App Store → Developer
pnpm test      # the suggestion engine
pnpm run pack  # → ica-app.zip, upload in ICA → App Store → Upload .zip
```

`pnpm mock` needs the [ICA repository](https://github.com/nordwestt/immich-community-apps) checked out next to this one.

> **Until `@immich-community-apps/sdk` 1.3.0 is on npm**, `pnpm-workspace.yaml` links the SDK from that same checkout (build it first). Afterwards, delete the `overrides` block and run `pnpm install`. The release workflow can't build before that.

| Path | What |
|---|---|
| `src/lib/heal.ts` | All detection, suggestions and grouping. Pure functions, tested in `heal.test.ts` |
| `src/lib/library.svelte.ts` | Library scan, dismissed photos |
| `src/lib/fixes.svelte.ts` | Undo window, saving, history |
| `src/routes/` | Checkup (`Home`), one-by-one (`Heal`), bulk (`Review`), `History` |

## Release

Bump `version` in `public/ica-app.json` (and `package.json`) and push to `main`: `.github/workflows/release.yml` publishes `ica-app.zip`. Add the `immich-community-app` topic to the repository to be listed in the App Store.
