import { feedMessenger } from "@/shared/feed-messaging";
import { ytafChannel } from "@/shared/messaging";
import { takeOverPage } from "@/shared/page-ownership";
import { createEffect } from "@/shared/reactivity/cell";
import { resetLazyUpdates } from "@/subscription-feed/dom/lazy/lazy-update";
import { startOpenMenuTracking } from "@/subscription-feed/dom/mirror/mirror-open-menu";
import { startNewBadgeDismissal } from "@/subscription-feed/dom/new-badge/new-badge";
import { startThumbnailHealer } from "@/subscription-feed/dom/update/thumbnail-heal";
import { initSettingsClient } from "@/subscription-feed/settings-state";

import { installDevBridge } from "./dev-bridge";
import { handleBrowseResponse } from "./feed-apply";
import { handleSubscriptionChange, startFeedMonitor } from "./feed-monitor";
import { startOtherPageMonitor } from "./other-page-monitor";
import { startVideoPageMonitor } from "./video-page-monitor";
import { beginVisit, PageKind, trackVisits, visit } from "./visit";

// Refetching a watch page every poll gets the video soft-blocked for the session, so the light updater
// stays off video pages; the opt-in video monitor reads them from InnerTube instead.
const MONITOR_BY_PAGE_KIND = {
  [PageKind.Feed]: startFeedMonitor,
  [PageKind.Video]: startVideoPageMonitor,
  [PageKind.Other]: startOtherPageMonitor
};

const MONITOR_SCRIPT_NAME = "monitor";

export function startSubscriptionMonitor() {
  const ownerSignal = takeOverPage(MONITOR_SCRIPT_NAME);
  startThumbnailHealer(ownerSignal);
  startNewBadgeDismissal(ownerSignal);
  startOpenMenuTracking(ownerSignal);
  installDevBridge(ownerSignal);

  const stopFeedMessages = feedMessenger.onMessage("browseResponse", ({ data }) => handleBrowseResponse(data));
  ownerSignal.addEventListener("abort", stopFeedMessages, { once: true });
  // Heard on every page, not only the feed: an unsubscribe made on a channel page has to be known on return
  ytafChannel.onMessage({
    handler: handleSubscriptionChange,
    signal: ownerSignal
  });
  initSettingsClient(ownerSignal);
  trackVisits(ownerSignal);
  beginVisit();
  createEffect({
    select: visit.get,
    signal: ownerSignal,
    run({ value: currentVisit, signal }) {
      signal.addEventListener("abort", resetLazyUpdates, { once: true });
      MONITOR_BY_PAGE_KIND[currentVisit.kind]({
        visit: currentVisit,
        signal
      });
    }
  });
}
