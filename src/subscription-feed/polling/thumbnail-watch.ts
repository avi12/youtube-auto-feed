import { startPoller } from "@/shared/reactivity/poller";
import { reconcileVisibleThumbnails } from "@/subscription-feed/dom/update/thumbnail-content-watch";
import { THUMBNAIL_WATCH_INTERVAL_MS } from "@/subscription-feed/utils/thumbnail-pace";

import { METADATA_POLL_INTERVAL_MS } from "./cadence";

// A/B-tested thumbnails swap the served picture under a stable feed URL, so the URL-keyed metadata
// diff never sees them. This periodic content check catches those variant swaps on visible tiles. Its
// clock is shared by every page, since each check downloads the pictures again.

export const thumbnailContentHashes = new Map<string, string>();
let lastWatchTime = 0;

export function claimThumbnailWatch() {
  const isWatchDue = Date.now() - lastWatchTime >= THUMBNAIL_WATCH_INTERVAL_MS;
  if (isWatchDue) {
    lastWatchTime = Date.now();
  }

  return isWatchDue;
}

export function makeThumbnailWatchDue() {
  lastWatchTime = 0;
}

export function postponeThumbnailWatch() {
  lastWatchTime = Date.now();
}

export function startThumbnailWatch(signal: AbortSignal) {
  startPoller({
    intervalMs: METADATA_POLL_INTERVAL_MS,
    firstDelayMs: METADATA_POLL_INTERVAL_MS,
    signal,
    async run() {
      if (claimThumbnailWatch()) {
        await reconcileVisibleThumbnails({
          contentHashes: thumbnailContentHashes,
          signal
        });
      }
    }
  });
}
