import { contentFromTile } from "@/subscription-feed/dom/rich-item";
import {
  CHANNEL_TRAILER_SELECTOR,
  GRID_SELECTOR,
  GRID_VIDEO_SELECTOR,
  LEGACY_SHELF_SELECTOR,
  RICH_ITEM_SELECTOR,
  RICH_SHELF_SELECTOR
} from "@/subscription-feed/dom/selectors";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { elementData } from "@/subscription-feed/utils/element-data";
import { isChannelVideoPlayerRenderer, isVideoRenderer } from "@/subscription-feed/youtube-api/guards";
import {
  parseChannelVideoPlayer,
  parseRenderer,
  parseRichItemContent
} from "@/subscription-feed/youtube-api/parse-video";

// Told apart by element, not by shape: a trailer's data also passes for a video renderer.
function parseTile(elTile: Element) {
  if (elTile.matches(RICH_ITEM_SELECTOR)) {
    const content = contentFromTile(elTile);
    return content ? parseRichItemContent(content) : null;
  }

  const data = elementData(elTile);
  if (elTile.matches(CHANNEL_TRAILER_SELECTOR)) {
    return isChannelVideoPlayerRenderer(data) ? parseChannelVideoPlayer(data) : null;
  }

  return isVideoRenderer(data) ? parseRenderer(data) : null;
}

function queryInOrder(...selectors: string[]) {
  return selectors.flatMap(selector => [...document.querySelectorAll<HTMLElement>(selector)]);
}

// The first tile showing a video speaks for it.
function snapshotTiles(elTiles: Element[]) {
  const snapshot = new Map<string, VideoSnapshot>();
  for (const elTile of elTiles) {
    const video = parseTile(elTile);
    if (video && !snapshot.has(video.videoId)) {
      snapshot.set(video.videoId, video);
    }
  }
  return snapshot;
}

// The subscriptions feed: shelves first, then the first grid's own tiles. A page without either is the
// legacy list layout.
export function readDomSnapshot() {
  const elGridContents = document.querySelector(`${GRID_SELECTOR} > #contents`);
  const snapshot = snapshotTiles([
    ...queryInOrder(`${RICH_SHELF_SELECTOR} ${RICH_ITEM_SELECTOR}`, `${LEGACY_SHELF_SELECTOR} ${GRID_VIDEO_SELECTOR}`),
    ...(elGridContents?.querySelectorAll(`:scope > ${RICH_ITEM_SELECTOR}`) ?? [])
  ]);
  return snapshot.size > 0 ? snapshot : snapshotTiles(queryInOrder(GRID_VIDEO_SELECTOR));
}

// Reads the metadata each video tile currently shows, document-wide and page-agnostic (grid lockups,
// legacy grid videos, the channel trailer). The page-agnostic metadata updater diffs fresh page data
// against this so it only patches tiles whose displayed metadata has actually drifted.
export function readGenericDomSnapshot() {
  return snapshotTiles(queryInOrder(RICH_ITEM_SELECTOR, GRID_VIDEO_SELECTOR, CHANNEL_TRAILER_SELECTOR));
}
