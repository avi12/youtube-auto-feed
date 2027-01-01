# Purpose

A browser extension that keeps the YouTube subscriptions feed (`/feed/subscriptions`) live: new uploads, status changes (upcoming -> live -> ended), removed videos, and metadata edits show up without a reload.

# Architecture

- Two MAIN-world content scripts on `youtube.com/*`:
  - `src/entrypoints/fetch-interceptor.content.ts` (runAt `document_start`) - mirrors YouTube's own InnerTube `/browse` response for `FEsubscriptions` to the subscriptions-feed monitor over a typed custom-event message channel.
  - The monitor - everything else. It is state-driven (see Concurrency), owns the polling, parses InnerTube into `VideoSnapshot[]`, diffs previous vs fresh snapshots for metadata edits (patched in place), and mirrors the response's order into the grid for added, removed and moved videos, all through Polymer-aware mutations.
- Polling cadence: the feed every 5s, other pages with video grids every 10s (metadata only). Polling pauses while the tab is hidden.
- The mobile site (`m.youtube.com`, for Firefox for Android) gets a MAIN-world monitor of its own. Its app is not Polymer: setting `.data` never repaints, so the monitor hands the merged feed to the app's own `reloadContinuationItemsCommand` through the `yt-innertube-command` window event, which keeps the tiles and the scroll. The grid's own `data.contents` keeps the first page forever, so the current feed is read off the tiles. Videos loaded by scrolling stay; only what a tile shows decides whether it changed.
- Video pages (`/watch`, `/shorts`) get an opt-in monitor of their own (popup setting, off by default). It never refetches the watch page HTML (that soft-blocks the video); it asks InnerTube `/next` - following the selected related chip and any scrolled pages - and lets YouTube refresh views, likes and date through YouTube's own update command. Switching it on refreshes at once, then every 10s; switching it off stops it.

# Concurrency

State cells (the visit, tab visibility, settings, a pending subscription change) drive everything; effects over them start the work and abort it when the state changes. Never start or stop a monitor by hand - change the state.

- Work that waits takes an `AbortSignal` and checks it after every wait, before it writes. What it put on the page is cleaned up either way
- Every change to the page is a task in the one page-write queue. Requests are made before a task is queued, never inside it; a task rereads the page when its turn comes and never waits for another task
- A newer write of the same kind replaces one still waiting, so a kind must carry everything its predecessor would have done
- An answer older than one already taken is dropped, and a result that was invalidated while in flight is never cached
- An update destroys the extension context but page-world code runs on, so a starting script takes the page over and retires the copy before it. Every listener, observer and channel is tied to the owner's signal; nothing may be started without one
- Repeating work uses the shared poller, which never overlaps its own turns; no bare `setInterval`

# Constraints

- Page is live YouTube. The extension mutates `ytd-rich-grid-renderer.data.contents` through Polymer's `elGrid.set(path, value)`, never through `innerHTML`.
- InnerTube renderer shapes vary (`videoRenderer`, `lockupViewModel`, `shortsLockupViewModel`, legacy `shelfRenderer` / `gridRenderer`). The shapes are modelled as Zod schemas in `youtube-api/schemas.ts` (optional fields, `looseObject` passthrough, leaves bottom out at real primitives) and validated through the guards/predicates the module exposes. Go through those; never index into raw shapes.
- YouTube ships a Web Animations polyfill: `Element.prototype.getAnimations`, `Element.prototype.animate` and the `Animation` globals are replaced and never report a CSS transition or animation. Read running motion through `document.getAnimations()` (native) filtered by `effect.target`, and tell CSS transitions apart by shape, not `instanceof`.
- Tile menus follow grid ownership: ytaf's open-menu tracking is inert while ytaf is switched off, and it yields a menu the moment another extension re-points the dropdown's anchor. The shared popup dropdown is left clean at rest - no inline `translate` or `transition` - since a peer reads either as a glide in flight.
- YouTube reuses a tile's elements for the next video and clears only what it painted itself. Per-video state (the watch-progress bar, badges) goes into the lockup data, followed by a new `data` reference so YouTube repaints; a node added to a tile by hand outlives its video and shows on the wrong one.
- Videos tagged `richItemRenderer.yssSemiSubscribed: true` belong to YouTube Semi-Subscribe, which lists them in the `/browse` response at their initial place. The extension never prunes them; in a rich shelf it adds one when the response lists it and removes it once that shelf in the response drops it. Videos semi-sub hides from subscribed channels are left out of the response and named in `richGridRenderer.yssHiddenVideoIds`; those leave the Latest band and every shelf at once, skipping the grace a briefly missing video gets. The contract version is announced as `globalThis.__ytafHonorsSemiSubTags` (1 = tags, 2 = hidden ids), which semi-sub checks before relying on either.
- **Section structure is read-only.** The extension may only append or remove videos within sections. It must not reorder, move, merge, dismantle, or tail-pin section markers. Whatever section order YouTube emits is what gets rendered, including repeats.
- Dev server: `bun run dev` (Edge) is the supported path, with `dev:chrome`, `dev:opera`, `dev:firefox` and `dev:android` (Firefox for Android on m.youtube.com) beside it. It is the shared Rust dev server `ext-dev-server` (github:avi12/ext-dev-server, pinned in `package.json`), set up in `devserver.toml`: it builds with `WXT_DEV_SERVER=1` (inline source maps and `__YTAF_DEBUG__`), opens the subscriptions feed in a muted clone of the real browser profile under `user-profiles/`, and on every save hot swaps the rebuild into the open YouTube tabs without reloading them. No content script cleans up after itself, so `[swap]` has the page world keep a ledger (the old copy's fetch wrapper, listeners, observers and timers are released) and removes the old copy's overlays and ghosts. It has no "browser without the extension" session: compare against a plain browser of your own. Each session logs to `.dev-logs/<browser>.log`

# Layout ordering

`ytd-rich-grid-renderer > #contents` is a flat list that mixes two kinds of items:

- **Section markers** wrapping either a rich shelf (with inner contents, e.g. `Shorts`, `Most relevant`) or a legacy shelf (header-only label like `Latest` with no inner contents).
- **Video items** emitted as direct grid siblings.

Band attribution is positional: any root-level video that follows a section header belongs to that section until the next header. The `Latest` band is special - its header is a title-only legacy shelf, and its videos are root siblings rather than nested in a rich shelf. Section detection must treat both shelf kinds as boundaries; do not regress to only counting rich shelves.

Within-section ordering (the only ordering the extension is allowed to influence):

- A finished livestream drops from front-of-band to its time-correct position.
- Upcoming -> live transitions move the video to the front of its band; live videos lead.
- New videos are inserted at the time-correct index using parsed seconds-ago from the published-time text.
- When a rich shelf's video set matches the API but the order differs, the shelf contents are re-emitted in API order.

Contract: **section markers stay exactly where YouTube placed them; the extension only adds or removes videos.**

# Stack

- Bun + tsx (Node)
- WXT extension framework
- TypeScript (100% type safety, let TypeScript infer types)
- @webext-core/messaging for message passing
- Chromium (Chrome, Edge, Opera) + Firefox MV3

# Code style

- Use the `browser` namespace
- Use early returns for readability and maintainability
- Use functional programming
- Use `for-of` instead of `.forEach`
- Use async/await whenever possible
- Use DRY with separation of concerns, prioritizing readability
- Minimize indentations
- Use modern browser and CSS features
- Don't use `window.` prefix
- Avoid `setTimeout` except for polling every 5 seconds
- Avoid comments - prefer descriptive names
- Don't use em dashes - use regular hyphens
- Don't annotate the type on a callback arrow function's parameter when it can be inferred
- Avoid nested try/catch - flatten with early returns or extracted functions
- Apply parallel modifications whenever possible
- Use object destructuring up to one level deep

# Naming conventions

- Variables and functions: `camelCase`, full words (no abbreviations)
- Module-level constants: `SCREAMING_SNAKE_CASE`
- Exception: event handler first parameter is always `e`

## Variable prefixes

- Element: `el` prefix (e.g. `elButton`)
- Index: `i` prefix (e.g. `iItem`, `iRun`, `iSlot`) - never an `Index`/`Idx` suffix or a bare noun like `slot`/`frame`/`left`. Use bare `i` only for the single index of a for loop/higher-order function. Exception: a semantic position that is a data field or comes from the YouTube API keeps the field name (e.g. `bandIndex`, `colIndex`).
- Boolean: always the `is` prefix (e.g. `isLoading`) - never `has`/`can`/`should`/`will`/`needs`/`did`/`was` (e.g. `isFullRebuildNeeded`, not `needsFullRebuild`; `isContentsPresent`, not `hasContents`). Phrased positively: use `isEnabled` + `!isEnabled`, never `isDisabled`, `isNotX`, `isMissing`, etc.

# Types

- 100% type safety: no `any`, avoid `unknown` unless absolutely necessary
- Let TypeScript infer variable and function return types - don't annotate explicitly
- Exception: type predicates require an explicit return type

# State comparison (Chrome = ground truth, no extension)

After every change, compare Edge (with extension) vs Chrome (no extension):

1. **Row counts per band** - Each band's video count must match Chrome's. Rows = ceil(count / 3) at 3-column layout.
2. **Video presence per band** - Every video Chrome shows in a band must appear in the same band on Edge. A video in the wrong band counts as missing from the correct band.

Run this script in both browsers to collect the state:

```js
(() => {
  const grid = document.querySelector("ytd-rich-grid-renderer");
  if (!grid?.data) return null;
  const contents = grid.data.contents ?? [];
  const bands = [];
  let currentSection = "";
  let currentInlineIds = null;
  for (const item of contents) {
    const inlineId =
      item?.richItemRenderer?.content?.videoRenderer?.videoId ??
      item?.richItemRenderer?.content?.lockupViewModel?.contentId ??
      item?.richItemRenderer?.content?.lockupViewModel?.videoId ??
      item?.richItemRenderer?.content?.shortsLockupViewModel?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
    if (inlineId) {
      if (!currentInlineIds) {
        currentInlineIds = [];
        bands.push({ section: currentSection || "(Latest)", ids: currentInlineIds });
      }
      currentInlineIds.push(inlineId);
      continue;
    }
    currentInlineIds = null;
    const shelfTitle = item?.richSectionRenderer?.content?.richShelfRenderer?.title?.runs?.[0]?.text;
    if (shelfTitle) {
      const shelfIds = (item?.richSectionRenderer?.content?.richShelfRenderer?.contents ?? [])
        .map(
          i =>
            i?.richItemRenderer?.content?.videoRenderer?.videoId ??
            i?.richItemRenderer?.content?.lockupViewModel?.contentId ??
            i?.richItemRenderer?.content?.lockupViewModel?.videoId ??
            i?.richItemRenderer?.content?.shortsLockupViewModel?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId
        )
        .filter(Boolean);
      bands.push({ section: shelfTitle, ids: shelfIds });
      currentSection = shelfTitle;
      continue;
    }
    const titleOnly = item?.richSectionRenderer?.content?.shelfRenderer?.title?.runs?.[0]?.text;
    if (titleOnly) currentSection = titleOnly;
  }
  return bands.map(b => ({ section: b.section, count: b.ids.length, ids: b.ids }));
})();
```

Compare output band-by-band: same section names, same counts, Chrome's IDs present in Edge's matching band. Any video in the wrong section is a bug.

# Workflow

- After each modification, run `bun run lint` across the project, and `bun run test` after touching anything asynchronous
- Commit messages must be short and to the point

# Hardcoded values

- Strings: use enums; if no enum fits, use a descriptive `SCREAMING_SNAKE_CASE` constant
- Numbers: use a descriptive `SCREAMING_SNAKE_CASE` constant

## Lint exemptions

- `__ytafFeedMessenger`, `__ytafHonorsSemiSubTags`, `__ytafDebug` and `__YTAF_DEBUG__` are read by other worlds (semi-sub, the dev server) under those exact names, so they are `allowedNames` in `.oxlintrc.json`
