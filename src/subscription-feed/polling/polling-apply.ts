import { detectAndApplyMetadataChanges, withStickyWatchProgress } from "@/subscription-feed/diff/metadata-diff";
import { cleanOrphanedGridItems } from "@/subscription-feed/dom/cleanup/orphan-cleanup";
import { mirrorFromApi } from "@/subscription-feed/dom/mirror/mirror";
import { pageSignal } from "@/subscription-feed/page-signal";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { isOnSubscriptionsPage } from "@/subscription-feed/utils/subscriptions-page";
import { browseResultFrom } from "@/subscription-feed/youtube-api/parse-response";

import { applyExclusively, type FeedPayload, state } from "./polling-state";

export function preloadSnapshotThumbnails(snapshots: VideoSnapshot[]) {
  for (const { thumbnailUrl } of snapshots) {
    if (thumbnailUrl) {
      new Image().src = thumbnailUrl;
    }
  }
}

export function applyChanges({ snapshots, apiContents, hiddenVideoIds }: FeedPayload) {
  return applyExclusively(async () => {
    const previousSnapshot = state.lastSnapshot;
    // Runs before the mirror so metadata changes on a structural poll patch the DOM instead of being absorbed.
    const { deferredVideoIds } = detectAndApplyMetadataChanges({
      previousSnapshot,
      freshSnapshots: snapshots
    });
    const freshSnapshot = new Map<string, VideoSnapshot>();
    for (const fresh of snapshots) {
      const previous = previousSnapshot.get(fresh.videoId);
      const isDeferred = !!previous && deferredVideoIds.has(fresh.videoId);
      freshSnapshot.set(
        fresh.videoId,
        isDeferred
          ? previous
          : withStickyWatchProgress({
              fresh,
              previous
            })
      );
    }

    await mirrorFromApi({
      apiContents,
      hiddenVideoIds,
      signal: pageSignal
    });
    cleanOrphanedGridItems();
    state.lastSnapshot = freshSnapshot;
  });
}

export function handleBrowseResponse(response: unknown) {
  const payload = isOnSubscriptionsPage() ? browseResultFrom(response) : null;
  if (!payload) {
    return;
  }

  preloadSnapshotThumbnails(payload.snapshots);
  state.pendingApiSnapshots = payload;
  state.pendingApiSnapshotsTime = Date.now();

  const isImmediatelyApplicable =
    state.isDomReady && !document.hidden && state.isEnabled && !state.isSubscriptionFetchInProgress;
  if (isImmediatelyApplicable) {
    applyChanges(payload).catch(() => {});
  }
}
