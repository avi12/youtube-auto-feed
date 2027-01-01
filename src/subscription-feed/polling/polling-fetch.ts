import type { SubscriptionChange } from "@/shared/messaging";
import { applyGenericMetadataUpdates, detectAndApplyMetadataChanges } from "@/subscription-feed/diff/metadata-diff";
import { cleanOrphanedGridItems } from "@/subscription-feed/dom/cleanup/orphan-cleanup";
import { dropUnsubscribedVideos } from "@/subscription-feed/dom/mirror/mirror";
import { reconcileVisibleThumbnails } from "@/subscription-feed/dom/update/thumbnail-content-watch";
import { pageSignal } from "@/subscription-feed/page-signal";
import { isOnSubscriptionsPage, isOnVideoPage } from "@/subscription-feed/utils/subscriptions-page";
import { fetchInitialVideos, fetchPageVideos } from "@/subscription-feed/youtube-api/fetch";
import { recordSubscriptionChange } from "@/subscription-feed/youtube-api/subscribed-channels";

import { applyChanges, preloadSnapshotThumbnails } from "./polling-apply";
import { applyExclusively, claimThumbnailWatch, isFeedReady, state } from "./polling-state";

export async function fetchFreshVideos() {
  const isPollEligible = isFeedReady() && state.isEnabled;
  if (!isPollEligible) {
    return;
  }

  const payload = await fetchInitialVideos({ signal: pageSignal });
  if (payload) {
    preloadSnapshotThumbnails(payload.snapshots);
    await applyChanges(payload);
  }
}

// The feed is asked through InnerTube; every other page has its own HTML re-fetched and its videos
// deep-collected. A video page is never polled here, not even in the moment between the address
// changing and YouTube announcing the navigation: refetching one gets the video soft-blocked.
export async function pollMetadata() {
  const isFeed = state.monitorMode === "feed";
  const isOnMonitoredPage = isOnSubscriptionsPage() === isFeed && !isOnVideoPage();
  const isMetadataPollEligible =
    isOnMonitoredPage && state.isDomReady && state.isEnabled && !state.isApplyingChanges && !document.hidden;
  if (!isMetadataPollEligible) {
    return;
  }

  const freshSnapshots = isFeed
    ? (await fetchInitialVideos({ signal: pageSignal }))?.snapshots
    : await fetchPageVideos({ signal: pageSignal });
  if (!freshSnapshots || state.isApplyingChanges) {
    return;
  }

  await applyExclusively(() => {
    if (!isFeed) {
      applyGenericMetadataUpdates(freshSnapshots);
      return;
    }

    state.lastSnapshot = detectAndApplyMetadataChanges({
      previousSnapshot: state.lastSnapshot,
      freshSnapshots
    }).snapshot;
  });

  // A/B-tested thumbnails swap the served picture under a stable feed URL, so the URL-keyed metadata
  // diff never sees them. This periodic content check catches those variant swaps on visible tiles.
  if (claimThumbnailWatch()) {
    await reconcileVisibleThumbnails({
      contentHashes: state.thumbnailContentHashes,
      signal: pageSignal
    }).catch(() => {});
  }
}

// The left channel's videos go at once from what is already known; the fetch then brings the feed YouTube
// now serves. While the feed is not on screen the change stays pending, so the user sees the videos leave.
export async function applySubscriptionChange() {
  const isApplicable = state.isSubscriptionChangePending && isFeedReady() && state.isEnabled && !document.hidden;
  if (!isApplicable) {
    return;
  }

  state.isSubscriptionChangePending = false;
  state.isSubscriptionFetchInProgress = true;
  try {
    await applyExclusively(async () => {
      await dropUnsubscribedVideos({ signal: pageSignal });
      cleanOrphanedGridItems();
    });
    await fetchFreshVideos();
  } finally {
    state.isSubscriptionFetchInProgress = false;
  }
}

export function handleSubscriptionChange(change: SubscriptionChange) {
  recordSubscriptionChange(change);
  state.isSubscriptionChangePending = true;
  applySubscriptionChange().catch(() => {});
}
