import { feedMessenger } from "@/shared/feed-messaging";
import { ytafChannel } from "@/shared/messaging";
import { startOpenMenuTracking } from "@/subscription-feed/dom/mirror/mirror-open-menu";
import { startNewBadgeDismissal } from "@/subscription-feed/dom/new-badge/new-badge";
import { startThumbnailHealer } from "@/subscription-feed/dom/update/thumbnail-heal";
import { initSettingsClient } from "@/subscription-feed/settings-state";

import { installDevBridge } from "./dev-bridge";
import { handleBrowseResponse } from "./polling-apply";
import { handleSubscriptionChange } from "./polling-fetch";
import { handleNavigation, handleSettingsChange } from "./polling-lifecycle";

export function startSubscriptionMonitor() {
  startThumbnailHealer();
  startNewBadgeDismissal();
  startOpenMenuTracking();
  installDevBridge();

  feedMessenger.onMessage("browseResponse", ({ data }) => handleBrowseResponse(data));
  // Heard on every page, not only the feed: an unsubscribe made on a channel page has to be known on return
  ytafChannel.onMessage(handleSubscriptionChange);
  initSettingsClient(handleSettingsChange);
  document.addEventListener("yt-navigate-finish", handleNavigation);
  handleNavigation();
}
