import { cleanOrphanedGridItems } from "@/subscription-feed/dom/cleanup/orphan-cleanup";
import { resetLazyUpdates } from "@/subscription-feed/dom/lazy/lazy-update";
import { isExtensionEnabled } from "@/subscription-feed/settings-state";
import { isOnSubscriptionsPage, isOnVideoPage } from "@/subscription-feed/utils/subscriptions-page";

import { initializeFeedPage, initializeGenericPage, startMetadataPolling } from "./polling-baseline";
import { fetchFreshVideos } from "./polling-fetch";
import { clearPolling, handlePageFocus, restartPolling, restartPollingAfter } from "./polling-schedule";
import { isFeedReady, ORPHAN_CLEANUP_INTERVAL_MS, state } from "./polling-state";
import { isVideoPageMonitorWanted, startVideoMonitoring, stopVideoMonitoring } from "./polling-video";

function startFeedMonitoring() {
  state.monitorMode = "feed";
  initializeFeedPage();
  document.addEventListener("visibilitychange", handlePageFocus);
  restartPolling();
  startMetadataPolling();
  state.orphanCleanupTimer = setInterval(() => {
    const isCleanableNow = state.isDomReady && !state.isApplyingChanges && state.isEnabled;
    if (isCleanableNow) {
      requestIdleCallback(cleanOrphanedGridItems);
    }
  }, ORPHAN_CLEANUP_INTERVAL_MS);
}

function stopMonitoring() {
  if (state.monitorMode === "video") {
    stopVideoMonitoring();
  }

  state.monitorMode = null;
  resetLazyUpdates();
  document.removeEventListener("visibilitychange", handlePageFocus);
  clearPolling();
  clearInterval(state.metadataPollingTimer);
  clearInterval(state.orphanCleanupTimer);
  state.contentObserver?.disconnect();
}

export function handleNavigation() {
  stopMonitoring();

  if (isOnSubscriptionsPage()) {
    startFeedMonitoring();
    return;
  }

  // Refetching a watch page every poll gets the video soft-blocked for the session, so the light
  // updater stays off video pages; the opt-in video monitor reads them from InnerTube instead.
  if (!isOnVideoPage()) {
    state.monitorMode = "light";
    initializeGenericPage();
    return;
  }

  if (isVideoPageMonitorWanted()) {
    startVideoMonitoring({ isImmediate: false });
  }
}

function syncFeedPolling() {
  if (state.isEnabled) {
    restartPollingAfter(fetchFreshVideos);
    return;
  }

  clearPolling();
}

export function handleSettingsChange() {
  const isFeedPollingToggled = isExtensionEnabled() !== state.isEnabled && isFeedReady();
  state.isEnabled = isExtensionEnabled();

  if (isFeedPollingToggled) {
    syncFeedPolling();
  }

  const isVideoMonitorActive = state.monitorMode === "video";
  const isVideoMonitorWanted = isVideoPageMonitorWanted();
  if (isVideoMonitorActive === isVideoMonitorWanted) {
    return;
  }

  stopMonitoring();

  if (isVideoMonitorWanted) {
    startVideoMonitoring({ isImmediate: true });
  }
}
