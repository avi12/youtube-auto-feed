import { startMobileFeedMonitor } from "@/mobile-feed/monitor";
import { takeOverPage } from "@/shared/page-ownership";
import { initSettingsClient } from "@/subscription-feed/settings-state";

const MOBILE_SCRIPT_NAME = "mobile-monitor";

export default defineContentScript({
  matches: ["https://m.youtube.com/*"],
  world: "MAIN",
  main() {
    const ownerSignal = takeOverPage(MOBILE_SCRIPT_NAME);
    initSettingsClient(ownerSignal);
    startMobileFeedMonitor(ownerSignal);
  }
});
