import { createEffect } from "@/shared/reactivity/cell";
import { startPoller } from "@/shared/reactivity/poller";
import { applyGenericMetadataUpdates } from "@/subscription-feed/diff/metadata-diff";
import { PageWrite, pageWrites } from "@/subscription-feed/page-writes";
import { isGenericContentReady } from "@/subscription-feed/readiness";
import { isExtensionEnabled } from "@/subscription-feed/settings-state";
import { fetchPageVideos } from "@/subscription-feed/youtube-api/fetch";

import { METADATA_POLL_INTERVAL_MS } from "./cadence";
import { trackPageReadiness } from "./page-readiness";
import { startThumbnailWatch } from "./thumbnail-watch";
import { isTabVisible, isVisitOver, PageKind, type Visit, visit } from "./visit";

// Light monitor for every page but the feed and the video pages: just the 10s metadata reconcile +
// thumbnail watch - no 5s feed poll, mirror, or orphan cleanup.

// The page's own HTML is re-fetched and its videos deep-collected. A video page is never polled here, not
// even in the moment between the address changing and YouTube announcing the navigation: refetching one
// gets the video soft-blocked.
export async function refreshOtherPage(signal: AbortSignal) {
  const isOnOtherPage = visit.get().kind === PageKind.Other && !isVisitOver();
  if (!isOnOtherPage) {
    return;
  }

  const requestedUrl = location.href;
  const freshSnapshots = await fetchPageVideos({ signal });
  const isAnswerUsable = !!freshSnapshots && location.href === requestedUrl;
  if (isAnswerUsable) {
    await pageWrites.enqueue({
      key: PageWrite.Metadata,
      signal,
      run: () => applyGenericMetadataUpdates(freshSnapshots)
    });
  }
}

export function startOtherPageMonitor({ signal }: { visit: Visit; signal: AbortSignal }) {
  const isReady = trackPageReadiness({
    isReady: isGenericContentReady,
    signal
  });
  let nextRefreshTime = 0;

  createEffect({
    select: () => isReady.get() && isTabVisible.get() && isExtensionEnabled(),
    signal,
    run({ value: isLive, signal: liveSignal }) {
      if (!isLive) {
        return;
      }

      startThumbnailWatch(liveSignal);
      startPoller({
        intervalMs: METADATA_POLL_INTERVAL_MS,
        firstDelayMs: Math.max(0, nextRefreshTime - Date.now()),
        signal: liveSignal,
        async run() {
          nextRefreshTime = Date.now() + METADATA_POLL_INTERVAL_MS;
          await refreshOtherPage(liveSignal);
        }
      });
    }
  });
}
