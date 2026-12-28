import type { SubscriptionChange } from "@/shared/messaging";
import { applyGenericMetadataUpdates, detectAndApplyMetadataChanges } from "@/subscription-feed/diff";
import { cleanOrphanedGridItems } from "@/subscription-feed/dom/cleanup/orphan-cleanup";
import { dropUnsubscribedVideos } from "@/subscription-feed/dom/mirror/mirror";
import {
  reconcileVisibleThumbnails,
  THUMBNAIL_WATCH_INTERVAL_MS
} from "@/subscription-feed/dom/update/thumbnail-content-watch";
import { isOnSubscriptionsPage } from "@/subscription-feed/utils/subscriptions-page";
import { fetchInitialVideos, fetchPageVideos } from "@/subscription-feed/youtube-api/fetch";
import { recordSubscriptionChange } from "@/subscription-feed/youtube-api/subscribed-channels";

import { type HandlerDeps, preloadSnapshotThumbnails } from "./polling-state";

export function createFetchHandlers({ state, getContext }: HandlerDeps) {
  async function fetchFreshVideos(isInitialLoad = false) {
    const isPollEligible = isOnSubscriptionsPage() && state.isDomReady && state.isEnabled;
    if (!isPollEligible) {
      return false;
    }

    const result = await fetchInitialVideos();
    if (!result) {
      return false;
    }

    preloadSnapshotThumbnails(result.snapshots);

    try {
      const isLayoutChange = await getContext().applyChanges({
        payload: result,
        isInitialLoad
      });
      return isLayoutChange;
    } catch {
      return false;
    }
  }

  async function fetchAndApplyMetadataUpdates() {
    const isMetadataPollEligible =
      isOnSubscriptionsPage() && state.isDomReady && state.isEnabled && !state.isApplyingChanges && !document.hidden;
    if (!isMetadataPollEligible) {
      return;
    }

    const result = await fetchInitialVideos();
    if (!result) {
      return;
    }

    if (state.isApplyingChanges) {
      return;
    }

    state.isApplyingChanges = true;
    try {
      state.lastSnapshot = detectAndApplyMetadataChanges({
        previousSnapshot: state.lastSnapshot,
        freshSnapshots: result.snapshots
      }).snapshot;
    } finally {
      state.isApplyingChanges = false;
    }

    await watchServedThumbnailVariants();
  }

  // The page-agnostic pass for every non-subscription page. Re-fetches the current page's HTML, deep-
  // collects its videos, and reconciles each tile (and the channel trailer) toward the fresh data.
  async function fetchAndApplyGenericMetadata() {
    const isGenericPollEligible =
      !isOnSubscriptionsPage() && state.isDomReady && state.isEnabled && !state.isApplyingChanges && !document.hidden;
    if (!isGenericPollEligible) {
      return;
    }

    const freshSnapshots = await fetchPageVideos();
    if (!freshSnapshots || state.isApplyingChanges) {
      return;
    }

    state.isApplyingChanges = true;
    try {
      applyGenericMetadataUpdates(freshSnapshots);
    } finally {
      state.isApplyingChanges = false;
    }

    await watchServedThumbnailVariants();
  }

  // A/B-tested thumbnails swap the served picture under a stable feed URL, so the URL-keyed metadata
  // diff never sees them. This periodic content check catches those variant swaps on visible tiles.
  async function watchServedThumbnailVariants() {
    const isWatchDue = Date.now() - state.lastThumbnailWatchTime >= THUMBNAIL_WATCH_INTERVAL_MS;
    if (!isWatchDue) {
      return;
    }

    state.lastThumbnailWatchTime = Date.now();
    await reconcileVisibleThumbnails({ contentHashes: state.thumbnailContentHashes }).catch(() => {});
  }

  async function dropUnsubscribedFromFeed() {
    if (state.isApplyingChanges) {
      return;
    }

    state.isApplyingChanges = true;
    try {
      await dropUnsubscribedVideos();
      cleanOrphanedGridItems();
    } finally {
      state.isApplyingChanges = false;
    }
  }

  // The left channel's videos go at once from what is already known; the fetch then brings the feed YouTube
  // now serves. While the feed is not on screen the change stays pending, so the user sees the videos leave.
  async function applySubscriptionChange() {
    const isFeedReady = isOnSubscriptionsPage() && state.isDomReady && state.isEnabled;
    const isApplicable = state.isSubscriptionChangePending && isFeedReady && !document.hidden;
    if (!isApplicable) {
      return;
    }

    state.isSubscriptionChangePending = false;
    state.isSubscriptionFetchInProgress = true;
    try {
      await dropUnsubscribedFromFeed();
      await fetchFreshVideos();
    } finally {
      state.isSubscriptionFetchInProgress = false;
    }
  }

  function handleSubscriptionChange(change: SubscriptionChange) {
    recordSubscriptionChange(change);
    state.isSubscriptionChangePending = true;
    applySubscriptionChange().catch(() => {});
  }

  return {
    fetchFreshVideos,
    fetchAndApplyMetadataUpdates,
    fetchAndApplyGenericMetadata,
    handleSubscriptionChange,
    applySubscriptionChange
  };
}
