# Architecture

How YouTube Auto Feed keeps the subscriptions feed (`/feed/subscriptions`) live - new
uploads, status changes (upcoming -> live -> ended), removals, and metadata edits appear
without a page reload.

This document traces the path a feed change takes, from YouTube's network response to the
animated DOM update, and points to where each concern lives. It is a map, not an API
reference - read it first, then open the folder for the stage you care about.

## The three pieces

The extension runs as three independent contexts on `youtube.com`:

1. **The interceptor** - a `MAIN`-world content script injected at `document_start`. It
   wraps `fetch` so it can see YouTube's own data without making extra requests.
2. **The monitor** - the other `MAIN`-world content script. It owns the polling loop and
   every DOM mutation. This is the bulk of the code (`src/subscription-feed/`).
3. **The popup** - a small Svelte settings UI. Its toggles (extension on/off,
   animations on/off, live video pages on/off) reach the monitor through a settings bridge.

`MAIN` world matters: the feed is rendered by YouTube's Polymer/Lit components, and the
extension drives those components directly (their data and methods only exist in the
page's own JavaScript world, not an isolated content-script world).

## The journey of a feed update

```mermaid
flowchart TD
    response["YouTube InnerTube /browse response"]
    response -->|the interceptor clones it| message["feed message"]
    message --> monitor["the monitor"]
    monitor --> parse["parse (youtube-api/)<br/>raw JSON → VideoSnapshot"]
    monitor --> diff["diff (diff/)<br/>previous vs fresh snapshot"]
    monitor --> apply["apply (dom/)<br/>mutate the live Polymer grid"]
```

1. **Capture.** The interceptor watches every `fetch`. When YouTube itself loads the
   subscriptions feed (an InnerTube `/browse` call for `FEsubscriptions`), the interceptor
   lets the real request through, then clones the JSON response and forwards it to the
   monitor over a typed custom-event channel. It also notices subscribe/unsubscribe calls
   and tells the monitor the feed changed. The monitor's own polling requests are tagged
   with a marker header so the interceptor ignores them (no infinite loop).

2. **Poll on a cadence.** Once on the subscriptions page, the monitor (`polling/`) refetches
   the feed every 5 seconds, after an initial ~10s settle, and pauses entirely while the tab is
   hidden. Other pages with video grids get a metadata-only pass every 10 seconds. The
   interceptor's captured `/browse` response seeds the first baseline; each subsequent poll
   asks InnerTube for the feed the way YouTube does (re-reading the page's HTML only when that
   fails), parses it, and hands it to the diff. An unsubscribe names its channel, so that
   channel's videos leave as soon as the feed is on screen, ahead of the refetch it triggers.

3. **Parse.** The raw InnerTube payload is messy and its shapes vary (videos, lockups,
   shorts, legacy shelves). `youtube-api/` validates it through Zod schemas and flattens it
   into a clean `VideoSnapshot[]` plus the raw grid contents. Nothing downstream touches raw
   InnerTube shapes directly.

4. **Diff.** `diff/` compares the previous snapshot with the fresh one and picks the videos
   whose metadata changed (title, view count, thumbnail, status). Added, removed and moved
   videos need no diff of their own: the mirror below works from the raw grid contents.

5. **Apply.** This is where the feed actually changes, all inside `dom/`:
   - **Metadata-only** edits patch the existing tile in place (`dom/update/`) - no reflow.
     A/B-tested thumbnails are a special case: YouTube swaps the served picture under a stable
     URL, so the URL-keyed diff never sees it. A periodic content check re-fetches the visible
     thumbnails and dissolves to the new picture only when the image bytes actually change.
     Other tests put each variant under its own path and draw one anew for every response, so a
     video also keeps its picture for that same 10-minute interval, whatever later responses say.
     Going live, or losing a working picture, changes it at once.
   - **Structural** changes (add / remove / reorder) go through the **mirror**
     (`dom/mirror/`). The mirror merges the fresh API ordering into the grid's current
     contents and writes the result back through Polymer, then animates the change with a
     Google-Meet-style slide: surviving tiles glide to their new slots, a new tile scales and
     fades in, a removed tile dissolves in place while its neighbours close the gap.
   - **Shelf pruning.** Rich shelves (`Most relevant`, `Shorts`) keep their own copies of
     videos, and YouTube inconsistently omits still-valid ones from a poll, so absence alone
     is not trusted there. A shelf video is removed only when it is genuinely gone or no longer
     wanted: subscription is read from the channels YouTube's sidebar data links to, and deletion
     is confirmed by a 404 from a lightweight oEmbed call. When that channel list misses a
     channel the Latest band shows, it was not read whole and nothing is removed. Insertion stays Latest-band only; this step never adds to a shelf.

## State drives the work

Nothing starts or stops a monitor by hand. The monitor's inputs are a few **cells** - the current
visit, whether the tab is visible, the settings, a pending subscription change, a feed response
YouTube just received - and **effects** over them decide what runs (`shared/reactivity/`, modelled on
Svelte's `$state` and `$effect`).

```mermaid
flowchart TD
    visit["visit<br/>(one per navigation)"] --> session["feed session<br/>snapshots, readiness"]
    session --> live["live feed<br/>ready + visible + switched on"]
    settings["settings"] --> live
    tab["tab visibility"] --> live
    live --> poller["poller, orphan cleanup, thumbnail watch"]
    live --> change["pending unsubscribe"]
    live --> announced["YouTube's own feed response"]
    poller --> queue["page-write queue<br/>one write at a time"]
    change --> queue
    announced --> queue
```

Five rules keep it free of races:

- **Work dies with the state that started it.** Each effect run gets an `AbortSignal`, aborted before
  the next run starts. Requests carry it, and code checks it after every wait, so an answer that
  arrives after a navigation or a switch-off is dropped.
- **One write at a time.** Every change to the page is a task in the page-write queue (`page-writes.ts`),
  as Vite does for hot updates. A write that finds another one running waits for its turn instead of
  being lost, and a newer write of the same kind replaces an older one still waiting. Requests are made
  before a task is queued, never inside it, and a task never waits for another task.
- **The newest answer wins.** Feed requests take a ticket, and an answer older than one already taken is
  dropped. A poller never starts a turn before the last one ended.
- **One copy owns the page.** Updating the extension cuts its content scripts off, but page-world code runs on. A
  script that starts takes the page over (`shared/page-ownership.ts`), which aborts everything the copy before
  it started: its monitors, listeners and observers, and the work it had in flight.
- **State belongs to its visit.** What the feed is known to show lives in the visit's session, so leftover
  work can only touch a session nobody reads any more.

## Video pages (opt-in)

With "Live video pages" switched on, a watch page (`/watch`) or a Short (`/shorts`) gets its own
monitor. Switching it on refreshes at once and then every 10 seconds; switching it off - or turning
the extension off - stops it, and a hidden tab skips its turns.

```mermaid
flowchart TD
    tick["every 10s / on switch-on / when the video ends"]
    tick --> native["YouTube's own update command<br/>views, likes, date"]
    tick --> next["InnerTube /next<br/>(+ selected chip feed, + scrolled pages)"]
    next --> header["title, tab title,<br/>subscriber count"]
    next --> related["related list:<br/>patch tiles, remove deleted"]
    next --> endscreen["end screen + Up next"]
    tick --> pictures["picture byte checks<br/>poster before playback, end screen"]
```

- **The watch page HTML is never refetched** - it carries a player request, and repeating it
  soft-blocks the video for the account. The page's data comes from `/next`, the call YouTube makes
  to build the page in the first place.
- **YouTube renders what it can itself.** View count, likes and date are refreshed by resolving the
  same update command YouTube polls on its own (its digits roll, the full count shows); the title goes
  through YouTube's own "update title" action. Only what YouTube cannot redo - related tiles, end
  screen tiles, the Shorts title - is patched in place, with the same pulse and crossfade as the feed.
- **The related list follows the screen.** A selected chip replaces the list with its own feed, and
  scrolling appends pages, so the refresh asks for the chip's feed and as many pages as are shown.
  Each `/next` answer is a fresh random draw, so a tile is refreshed whenever a draw includes it.
- **Deleted recommendations leave.** A tile missing from several draws in a row is checked against
  oEmbed; a 404 dissolves it out while the tiles below glide up. It is also cut from every chip's
  cached list and pruned from any re-render, so switching chips never brings it back.
- **The player's own pictures** (the poster before playback, the end-screen suggestions, including
  the full grid opened with V) keep their URL when a creator replaces a thumbnail, so their bytes are
  compared with a fresh download and swapped when they differ.

## Where things live

```
src/
  entrypoints/
    fetch-interceptor.content.ts   the interceptor (wraps fetch)
    main.content.ts                starts the monitor
    popup/                         settings UI (Svelte)
    styles.content/                injected CSS (the animations)
  shared/                          cross-context messaging + settings storage
    reactivity/                    cells + effects, the serial queue, the poller
  subscription-feed/               the monitor
    page-writes.ts                 the one queue every change to the page goes through
    polling/                       what runs when: visits, the feed session, one monitor per page kind
    youtube-api/                   parse raw InnerTube -> VideoSnapshot (Zod-validated);
                                   watch-page + oEmbed probes for shelf-prune subscription/availability
    diff/                          previous vs fresh -> the videos whose metadata changed
    dom/                           everything that touches the page
      query/                       read the current grid into a snapshot
      mirror/                      live-mirror the API into the grid + FLIP/ghost animations;
                                   prune unsubscribed/deleted shelf videos
      update/                      patch a single tile's metadata in place; watch A/B thumbnail swaps
      video-page/                  the opt-in video page updater: header, related list, end screen
      cleanup/                     remove orphaned / stale grid items
      lazy/                        defer off-viewport changes (animate only what's visible)
      selectors.ts, feed-grid.ts, rich-item.ts, animations.ts   shared DOM helpers
    types/                         InnerTube + Polymer type models
    utils/                         small shared helpers
```

A useful way in: pick a stage from "the journey" above, open the matching folder, and the
file names describe themselves (e.g. `mirror/mirror-glide`, `mirror/mirror-ghosts`).

## Rules the code must respect

These are hard constraints - breaking them corrupts the live feed:

- **Section structure is read-only.** The extension may only add or remove videos within a
  section. It must never reorder, merge, or move the section markers YouTube emits - whatever
  order (including repeats) YouTube sends is what gets rendered.
- **Mutate through Polymer, never `innerHTML`.** The grid's contents are changed by calling
  the grid component's own `set(path, value)`; it exposes no splice/push, and raw HTML edits
  break it.
- **Go through the schemas.** InnerTube shapes vary and are modelled as Zod schemas; read
  them through those guards, never by indexing into raw shapes.
- **Animate only what the viewer can see.** Off-viewport changes apply instantly; the FLIP /
  ghost animations are reserved for tiles in (or near) the viewport.

## Dev + verification

`bun run dev` launches the supported dev loop (Edge, hot swap on save), run by the shared
Rust dev server `ext-dev-server` (pinned in `package.json`, set up in `devserver.toml`). The
extension targets Chromium (Chrome / Edge / Opera) and Firefox MV3; per-target minimum
browser versions are declared in `wxt.config.ts`. Because the page is live YouTube, changes
are verified by comparing the extension's grid against a no-extension browser as ground
truth (see `CLAUDE.md`).
