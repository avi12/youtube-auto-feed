import { refreshVideoPage, resetVideoPageTracking } from "@/subscription-feed/dom/video-page";
import { isMainPlayerVideo } from "@/subscription-feed/dom/video-page/player-pictures";
import { pageSignal } from "@/subscription-feed/page-signal";
import { isVideoPageUpdatesEnabled } from "@/subscription-feed/settings-state";
import { isOnVideoPage, videoIdFromLocation } from "@/subscription-feed/utils/subscriptions-page";

import { applyExclusively, claimThumbnailWatch, METADATA_POLL_INTERVAL_MS, state } from "./polling-state";

// The opt-in video page monitor (/watch and /shorts). It runs while the viewer has it switched on and
// the extension is enabled: switching it on refreshes at once and then every 10s, switching it off stops
// it. A video finishing refreshes at once, so the end screen opens on current suggestions, and so does
// the tab coming back into view. While the tab is hidden, ticks are skipped.

export function isVideoPageMonitorWanted() {
  return isOnVideoPage() && state.isEnabled && isVideoPageUpdatesEnabled();
}

export async function pollVideoPage() {
  const videoId = videoIdFromLocation();
  const isRefreshEligible =
    state.monitorMode === "video" && isVideoPageMonitorWanted() && !!videoId && !document.hidden;
  if (!isRefreshEligible) {
    return;
  }

  await applyExclusively(() =>
    refreshVideoPage({
      videoId,
      isPictureCheckDue: claimThumbnailWatch(),
      signal: pageSignal
    })
  );
}

function refreshNow() {
  pollVideoPage().catch(() => {});
}

function handleVideoEnded(event: Event) {
  if (isMainPlayerVideo(event.target)) {
    state.lastThumbnailWatchTime = 0;
    refreshNow();
  }
}

// A video page that just loaded already shows fresh data, so navigation waits a tick before the first
// refresh; the viewer switching the monitor on (or re-enabling the extension) refreshes at once.
export function startVideoMonitoring({ isImmediate }: { isImmediate: boolean }) {
  state.monitorMode = "video";
  state.lastThumbnailWatchTime = isImmediate ? 0 : Date.now();
  // Media events do not bubble; a capturing listener still sees the player's <video> end.
  document.addEventListener("ended", handleVideoEnded, { capture: true });
  document.addEventListener("visibilitychange", refreshNow);
  state.metadataPollingTimer = setInterval(refreshNow, METADATA_POLL_INTERVAL_MS);

  if (isImmediate) {
    refreshNow();
  }
}

export function stopVideoMonitoring() {
  document.removeEventListener("ended", handleVideoEnded, { capture: true });
  document.removeEventListener("visibilitychange", refreshNow);
  resetVideoPageTracking();
}
