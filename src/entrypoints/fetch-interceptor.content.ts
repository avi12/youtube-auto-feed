import { isRequest } from "@/shared/dom-guards";
import { feedMessenger } from "@/shared/feed-messaging";
import { ytafChannel } from "@/shared/messaging";
import { OWN_REQUEST_MARKER_HEADER } from "@/shared/own-request";
import { readRequestText } from "@/shared/request-text";
import { z } from "@/shared/zod";
import { createGuard } from "@/shared/zod-guard";

declare global {
  // Exposed so the CDP test harness can inject browse responses through the interceptor's messenger.
  var __ytafFeedMessenger: typeof feedMessenger | undefined;
  // The YouTube Semi-Subscribe contract version: 1 keeps the videos it tags, so it may list Shorts; 2 also
  // removes the videos it names as hidden.
  var __ytafHonorsSemiSubTags: number | undefined;
}

const BROWSE_ENDPOINT = "/youtubei/v1/browse";
const SEMI_SUB_CONTRACT_VERSION = 2;
const SUBSCRIPTION_ENDPOINT = "/youtubei/v1/subscription/";
const SUBSCRIBE_ENDPOINT = `${SUBSCRIPTION_ENDPOINT}subscribe`;
const SUBSCRIPTIONS_BROWSE_ID = "FEsubscriptions";

const subscriptionRequestSchema = z.looseObject({ channelIds: z.array(z.string()) });
const isOwnRequest = createGuard(z.looseObject({ [OWN_REQUEST_MARKER_HEADER]: z.string() }));

function channelIdsFromRequest(requestText: string) {
  try {
    const parsed = subscriptionRequestSchema.safeParse(JSON.parse(requestText));
    return parsed.success ? parsed.data.channelIds : [];
  } catch {
    return [];
  }
}

export default defineContentScript({
  matches: ["https://www.youtube.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    globalThis.__ytafFeedMessenger = feedMessenger;
    globalThis.__ytafHonorsSemiSubTags = SEMI_SUB_CONTRACT_VERSION;
    const originalFetch = fetch.bind(globalThis);

    globalThis.fetch = async (input, init) => {
      const url = isRequest(input) ? input.url : String(input);
      const isMirroredBrowse = url.includes(BROWSE_ENDPOINT) && !isOwnRequest(init?.headers);
      if (isMirroredBrowse) {
        const requestText = readRequestText(input, init).catch(() => "");
        const response = await originalFetch(input, init);
        const isSubscriptionsFeed = (await requestText).includes(SUBSCRIPTIONS_BROWSE_ID);
        if (isSubscriptionsFeed) {
          response
            .clone()
            .json()
            .then(data => feedMessenger.sendMessage("browseResponse", data))
            .catch(() => {});
        }

        return response;
      }

      if (url.includes(SUBSCRIPTION_ENDPOINT)) {
        const requestText = readRequestText(input, init).catch(() => "");
        const response = await originalFetch(input, init);
        if (response.ok) {
          ytafChannel.sendMessage({
            type: "subscription-change",
            channelIds: channelIdsFromRequest(await requestText),
            isSubscribed: url.includes(SUBSCRIBE_ENDPOINT)
          });
        }

        return response;
      }

      return originalFetch(input, init);
    };
  }
});
