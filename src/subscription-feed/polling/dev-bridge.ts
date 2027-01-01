import { IS_DEV_BUILD } from "@/shared/warn-in-dev";
import { absenceCountByVideoId } from "@/subscription-feed/dom/mirror/mirror-constants";
import { badgeExpiryByVideoId, seenVideoIds } from "@/subscription-feed/dom/new-badge/new-badge";
import { GRID_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import { reconcileVisibleThumbnails } from "@/subscription-feed/dom/update/thumbnail-content-watch";
import { settings } from "@/subscription-feed/settings-state";
import { thumbnailPictureKey } from "@/subscription-feed/utils/thumbnail-change";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

import { readTilePicture, startBlankThumbnailDetector } from "./blank-detector";
import { handleBrowseResponse, refreshFeed } from "./feed-apply";
import { handleSubscriptionChange, isPollingPaused } from "./feed-monitor";
import { announcedFeed, feedSession, pendingSubscriptionChange } from "./feed-session";
import { refreshOtherPage } from "./other-page-monitor";
import { thumbnailContentHashes } from "./thumbnail-watch";
import { pollVideoPage } from "./video-page-monitor";
import { beginVisit, isTabVisible, visit } from "./visit";

declare global {
  var __ytafDebug: ReturnType<typeof createDevBridge> | undefined;
}

// One call to answer "why is this video's tile not what I expect": the diff's stored snapshot, the
// live grid data, the painted <img>, the content-watch hash, and the pagination-absence counter.
function inspectVideo(videoId: string) {
  const elItem = [...document.querySelectorAll<HTMLElement>(GRID_ITEM_SELECTOR)].find(
    elGridItem => videoIdFromElement(elGridItem) === videoId
  );
  const picture = elItem && readTilePicture(elItem);
  const dataUrl = picture?.dataUrl ?? "";
  const paintedSrc = picture?.paintedSrc ?? null;
  return {
    snapshot: feedSession.get()?.snapshots.get(videoId),
    isInDom: !!elItem,
    dataUrl,
    paintedSrc,
    paintedWidth: picture?.elImg?.naturalWidth ?? null,
    isPaintedStale: !!paintedSrc && thumbnailPictureKey(paintedSrc) !== thumbnailPictureKey(dataUrl),
    contentHash: thumbnailContentHashes.get(dataUrl) ?? null,
    absenceCount: absenceCountByVideoId.get(videoId) ?? 0
  };
}

const { signal: bridgeSignal } = new AbortController();

async function refreshFeedNow() {
  const session = feedSession.get();
  if (session?.isReady.get()) {
    await refreshFeed({
      session,
      signal: session.signal
    });
  }
}

function createDevBridge() {
  return {
    pausePolling: () => isPollingPaused.set(true),
    resumePolling: () => isPollingPaused.set(false),
    fetchFreshVideos: refreshFeedNow,
    metadataPoll: () => refreshOtherPage(bridgeSignal),
    videoPagePoll: () => pollVideoPage(bridgeSignal),
    watchThumbnails: () =>
      reconcileVisibleThumbnails({
        contentHashes: thumbnailContentHashes,
        signal: bridgeSignal
      }),
    snapshot: (videoId: string) => feedSession.get()?.snapshots.get(videoId),
    inspect: inspectVideo,
    state: {
      visit,
      isTabVisible,
      settings,
      feedSession,
      announcedFeed,
      pendingSubscriptionChange
    },
    context: {
      handleBrowseResponse,
      handleNavigation: beginVisit,
      handleSubscriptionChange
    },
    absenceCountByVideoId,
    badgeExpiryByVideoId,
    seenVideoIds,
    blankReport: startBlankThumbnailDetector()
  };
}

export function installDevBridge() {
  if (IS_DEV_BUILD) {
    globalThis.__ytafDebug = createDevBridge();
  }
}
