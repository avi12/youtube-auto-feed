import { isAnchorElement } from "@/shared/dom-guards";
import { applyWithDissolve } from "@/subscription-feed/dom/update/dissolve";
import { crossfadeBackgroundImage } from "@/subscription-feed/dom/update/thumbnail";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { holdThumbnail, isThumbnailSwapDue } from "@/subscription-feed/utils/thumbnail-pace";
import { videoIdFromWatchHref } from "@/subscription-feed/utils/video-id";
import { type EndScreenVideo, endScreenVideosFromWatchNext } from "@/subscription-feed/youtube-api/parse-watch-next";

import { pageWatchNext } from "./current-video";
import { findPlayer, paintedBackgroundUrl, refreshPlayerPicture } from "./player-pictures";

// The suggestions the player shows when a video finishes: the end-screen wall (the current grid and the
// older wall it replaced) and the "Up next" autoplay card. The player builds them once from the page's
// /next copy and composes their detail lines itself ("28M • 6y ago", "Channel • 28M"), so a detail line is
// refreshed by swapping just the view count and date it shows for the current ones - never rebuilt -
// which keeps the player's own wording and order. What each tile shows is remembered per video, falling
// back to the page's copy the player built it from.

interface EndScreenTileLayout {
  tileSelector: string;
  imageSelector: string;
  titleSelector: string;
  detailSelectors: string[];
}

const END_SCREEN_TILE_LAYOUTS: EndScreenTileLayout[] = [
  {
    tileSelector: "a.ytp-modern-videowall-still",
    imageSelector: ".ytp-modern-videowall-still-image",
    titleSelector: ".ytp-modern-videowall-still-info-title",
    detailSelectors: [".ytp-modern-videowall-still-info-author", ".ytp-modern-videowall-still-view-count-and-date-info"]
  },
  {
    tileSelector: "a.ytp-videowall-still",
    imageSelector: ".ytp-videowall-still-image",
    titleSelector: ".ytp-videowall-still-info-title",
    detailSelectors: [".ytp-videowall-still-info-author"]
  },
  {
    tileSelector: ".ytp-autonav-endscreen-upnext-container",
    imageSelector: ".ytp-autonav-endscreen-upnext-thumbnail",
    titleSelector: ".ytp-autonav-endscreen-upnext-title",
    detailSelectors: [".ytp-autonav-view-and-date", ".ytp-autonav-author-and-view"]
  }
];

function createTracking() {
  return {
    paintedByVideoId: new Map<string, Prettify<EndScreenVideo>>(),
    checkedPictures: new WeakSet<HTMLElement>()
  };
}

// Replaced rather than cleared, so work still running for the previous video keeps to its own copy.
let tracking = createTracking();

export function resetEndScreenTracking() {
  tracking = createTracking();
}

interface EndScreenTile {
  elTile: HTMLElement;
  elImage: HTMLElement | null;
  layout: EndScreenTileLayout;
  videoId: string;
}

function videoIdFromEndScreenTile(elTile: HTMLElement) {
  return videoIdFromWatchHref(isAnchorElement(elTile) ? elTile.href : elTile.querySelector("a")?.href);
}

function readEndScreenTiles() {
  const elPlayer = findPlayer();
  const tiles: EndScreenTile[] = [];
  for (const layout of END_SCREEN_TILE_LAYOUTS) {
    for (const elTile of elPlayer?.querySelectorAll<HTMLElement>(layout.tileSelector) ?? []) {
      const videoId = videoIdFromEndScreenTile(elTile);
      if (videoId) {
        tiles.push({
          elTile,
          elImage: elTile.querySelector<HTMLElement>(layout.imageSelector),
          layout,
          videoId
        });
      }
    }
  }
  return tiles;
}

function detailParts({ viewCountText, publishedTimeText }: Prettify<EndScreenVideo>) {
  return [viewCountText, publishedTimeText];
}

type RefreshedDetailParams = Prettify<{
  text: string;
  shownVersions: Prettify<EndScreenVideo>[];
  fresh: Prettify<EndScreenVideo>;
}>;

function refreshedDetail({ text, shownVersions, fresh }: RefreshedDetailParams) {
  const shown = shownVersions.find(version => detailParts(version).some(part => part !== "" && text.includes(part)));
  if (!shown) {
    return text;
  }

  const freshParts = detailParts(fresh);
  let refreshed = text;
  for (const [iPart, shownPart] of detailParts(shown).entries()) {
    const freshPart = freshParts[iPart];
    refreshed = shownPart && freshPart ? refreshed.replace(shownPart, freshPart) : refreshed;
  }

  return refreshed;
}

function pathOf(url: string) {
  return new URL(url, location.origin).pathname;
}

type RefreshEndScreenTileParams = Prettify<
  EndScreenTile & {
    shownVersions: Prettify<EndScreenVideo>[];
    fresh: Prettify<EndScreenVideo>;
    signal: AbortSignal;
  }
>;

async function refreshEndScreenTile({
  elTile,
  elImage,
  layout,
  videoId,
  shownVersions,
  fresh,
  signal
}: RefreshEndScreenTileParams) {
  const textChanges = new Map<HTMLElement, string>();
  for (const selector of [layout.titleSelector, ...layout.detailSelectors]) {
    const elNode = elTile.querySelector<HTMLElement>(selector);
    if (!elNode) {
      continue;
    }

    const text = elNode.textContent;
    const refreshed =
      selector === layout.titleSelector
        ? fresh.title || text
        : refreshedDetail({
            text,
            shownVersions,
            fresh
          });
    if (refreshed !== text) {
      textChanges.set(elNode, refreshed);
    }
  }

  applyWithDissolve({
    elements: [...textChanges.keys()],
    apply() {
      for (const [elNode, newText] of textChanges) {
        elNode.textContent = newText;
      }
    }
  });

  const isPictureMoved =
    !!elImage && fresh.thumbnailUrl !== "" && pathOf(paintedBackgroundUrl(elImage)) !== pathOf(fresh.thumbnailUrl);
  const isSwapWanted = isPictureMoved && isThumbnailSwapDue(videoId);
  if (isSwapWanted) {
    holdThumbnail(videoId);
    await crossfadeBackgroundImage({
      elImage,
      src: fresh.thumbnailUrl,
      isStillShown: () => !signal.aborted && videoIdFromEndScreenTile(elTile) === videoId
    });
  }
}

type ApplyEndScreenUpdatesParams = Prettify<{
  freshVideos: Map<string, Prettify<EndScreenVideo>>;
  signal: AbortSignal;
}>;

// The text is current on return; the promises settle once the pictures have been crossfaded in.
export function applyEndScreenUpdates({ freshVideos, signal }: ApplyEndScreenUpdatesParams) {
  const { paintedByVideoId } = tracking;
  const watchNext = pageWatchNext();
  const pageVideos = watchNext ? endScreenVideosFromWatchNext(watchNext) : new Map<string, Prettify<EndScreenVideo>>();
  const refreshes: Promise<void>[] = [];
  const paintedVideos: Prettify<EndScreenVideo>[] = [];
  for (const tile of readEndScreenTiles()) {
    const fresh = freshVideos.get(tile.videoId);
    if (!fresh) {
      continue;
    }

    const shownVersions = [paintedByVideoId.get(tile.videoId), pageVideos.get(tile.videoId)].filter(
      version => version !== undefined
    );
    refreshes.push(
      refreshEndScreenTile({
        ...tile,
        shownVersions,
        fresh,
        signal
      })
    );
    paintedVideos.push(fresh);
  }

  // Recorded last: one video can have several tiles, each read against what it showed before.
  for (const fresh of paintedVideos) {
    paintedByVideoId.set(fresh.videoId, fresh);
  }
  return refreshes;
}

type RefreshEndScreenPicturesParams = Prettify<{
  isRecheckDue: boolean;
  signal: AbortSignal;
}>;

// Same-URL picture swaps on the tiles actually on screen. Pressing V on the end screen expands it into
// the full suggestion grid, so a tile first seen since the last check is checked on the next poll
// instead of waiting for the slower re-check of every tile.
export async function refreshEndScreenPictures({ isRecheckDue, signal }: RefreshEndScreenPicturesParams) {
  if (isRecheckDue) {
    tracking.checkedPictures = new WeakSet();
  }

  const { checkedPictures } = tracking;
  const elImages = readEndScreenTiles().flatMap(({ elImage }) => {
    const isUnchecked = !!elImage && elImage.checkVisibility() && !checkedPictures.has(elImage);
    return isUnchecked ? [elImage] : [];
  });
  await Promise.all(
    elImages.map(elImage =>
      refreshPlayerPicture({
        elImage,
        signal
      })
    )
  );

  if (signal.aborted) {
    return;
  }

  for (const elImage of elImages) {
    checkedPictures.add(elImage);
  }
}
