import { createEffect } from "@/shared/reactivity/cell";
import { startPoller } from "@/shared/reactivity/poller";
import { refreshVideoPage, resetVideoPageTracking } from "@/subscription-feed/dom/video-page";
import { isMainPlayerVideo } from "@/subscription-feed/dom/video-page/player-pictures";
import { isExtensionEnabled, isVideoPageUpdatesEnabled, settingsChangedAt } from "@/subscription-feed/settings-state";
import { videoIdFromLocation } from "@/subscription-feed/utils/subscriptions-page";

import { METADATA_POLL_INTERVAL_MS } from "./cadence";
import { claimThumbnailWatch, makeThumbnailWatchDue, postponeThumbnailWatch } from "./thumbnail-watch";
import { isTabVisible, type Visit } from "./visit";

// The opt-in video page monitor (/watch and /shorts). It runs while the viewer has it switched on and
// the extension is enabled: switching it on refreshes at once and then every 10s, switching it off stops
// it. A video finishing refreshes at once, so the end screen opens on current suggestions, and so does
// the tab coming back into view. While the tab is hidden it stands still.

export async function pollVideoPage(signal: AbortSignal) {
  const videoId = videoIdFromLocation();
  if (videoId) {
    await refreshVideoPage({
      videoId,
      isPictureCheckDue: claimThumbnailWatch(),
      signal
    });
  }
}

interface RunVideoMonitorParams {
  isImmediate: boolean;
  signal: AbortSignal;
}

function runVideoMonitor({ isImmediate, signal }: RunVideoMonitorParams) {
  let poller: ReturnType<typeof startPoller> | null = null;
  let firstDelayMs = isImmediate ? 0 : METADATA_POLL_INTERVAL_MS;
  if (isImmediate) {
    makeThumbnailWatchDue();
  } else {
    postponeThumbnailWatch();
  }

  createEffect({
    select: isTabVisible.get,
    signal,
    run({ value: isVisible, signal: visibleSignal }) {
      poller = isVisible
        ? startPoller({
            intervalMs: METADATA_POLL_INTERVAL_MS,
            firstDelayMs,
            signal: visibleSignal,
            run: () => pollVideoPage(visibleSignal)
          })
        : null;
      firstDelayMs = 0;
    }
  });

  // Media events do not bubble; a capturing listener still sees the player's <video> end.
  document.addEventListener(
    "ended",
    event => {
      if (isMainPlayerVideo(event.target)) {
        makeThumbnailWatchDue();
        poller?.runNow();
      }
    },
    {
      capture: true,
      signal
    }
  );
  signal.addEventListener("abort", resetVideoPageTracking, { once: true });
}

// A video page that just loaded already shows fresh data, so navigation waits a tick before the first
// refresh; the viewer switching the monitor on (or re-enabling the extension) refreshes at once.
export function startVideoPageMonitor({ visit, signal }: { visit: Visit; signal: AbortSignal }) {
  createEffect({
    select: () => isExtensionEnabled() && isVideoPageUpdatesEnabled(),
    signal,
    run({ value: isWanted, signal: wantedSignal }) {
      if (isWanted) {
        runVideoMonitor({
          isImmediate: settingsChangedAt() >= visit.arrivedAt,
          signal: wantedSignal
        });
      }
    }
  });
}
