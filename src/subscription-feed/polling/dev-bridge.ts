import { IS_DEV_BUILD } from "@/shared/warn-in-dev";
import { absenceCountByVideoId } from "@/subscription-feed/dom/mirror/mirror-constants";
import { badgeExpiryByVideoId, seenVideoIds } from "@/subscription-feed/dom/new-badge/new-badge";
import { GRID_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import { reconcileVisibleThumbnails } from "@/subscription-feed/dom/update/thumbnail-content-watch";
import { pageSignal } from "@/subscription-feed/page-signal";
import { thumbnailPictureKey } from "@/subscription-feed/utils/thumbnail-change";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

import { readTilePicture, startBlankThumbnailDetector } from "./blank-detector";
import { handleBrowseResponse } from "./polling-apply";
import { fetchFreshVideos, handleSubscriptionChange, pollMetadata } from "./polling-fetch";
import { handleNavigation, handleSettingsChange } from "./polling-lifecycle";
import { clearPolling, restartPolling } from "./polling-schedule";
import { state } from "./polling-state";
import { pollVideoPage } from "./polling-video";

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
    snapshot: state.lastSnapshot.get(videoId),
    isInDom: !!elItem,
    dataUrl,
    paintedSrc,
    paintedWidth: picture?.elImg?.naturalWidth ?? null,
    isPaintedStale: !!paintedSrc && thumbnailPictureKey(paintedSrc) !== thumbnailPictureKey(dataUrl),
    contentHash: state.thumbnailContentHashes.get(dataUrl) ?? null,
    absenceCount: absenceCountByVideoId.get(videoId) ?? 0
  };
}

function createDevBridge() {
  return {
    pausePolling: clearPolling,
    resumePolling: restartPolling,
    fetchFreshVideos,
    metadataPoll: pollMetadata,
    videoPagePoll: pollVideoPage,
    watchThumbnails: () =>
      reconcileVisibleThumbnails({
        contentHashes: state.thumbnailContentHashes,
        signal: pageSignal
      }),
    snapshot: (videoId: string) => state.lastSnapshot.get(videoId),
    inspect: inspectVideo,
    state,
    context: {
      handleBrowseResponse,
      handleNavigation,
      handleSettingsChange,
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
