import { startSubscriptionMonitor } from "@/subscription-feed/polling/polling";

export default defineContentScript({
  matches: ["https://www.youtube.com/*"],
  world: "MAIN",
  main() {
    startSubscriptionMonitor();
  }
});
