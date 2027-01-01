import { isRequest } from "@/shared/dom-guards";
import { feedMessenger } from "@/shared/feed-messaging";
import { OWN_REQUEST_MARKER_HEADER, SUBSCRIPTIONS_BROWSE_ID } from "@/shared/innertube-requests";
import { ytafChannel } from "@/shared/messaging";
import { takeOverPage } from "@/shared/page-ownership";
import { warnInDev } from "@/shared/warn-in-dev";
import { z } from "@/shared/zod";
import { createGuard } from "@/shared/zod-guard";

declare global {
  // Exposed so the CDP test harness can inject browse responses through the interceptor's messenger.
  var __ytafFeedMessenger: typeof feedMessenger | undefined;
  // The YouTube Semi-Subscribe contract version: 1 keeps the videos it tags, so it may list Shorts; 2 also
  // removes the videos it names as hidden.
  var __ytafHonorsSemiSubTags: number | undefined;
}

const INTERCEPTOR_SCRIPT_NAME = "interceptor";
const GZIP_ENCODING = "gzip";
const BROWSE_ENDPOINT = "/youtubei/v1/browse";
const SEMI_SUB_CONTRACT_VERSION = 2;
const SUBSCRIPTION_ENDPOINT = "/youtubei/v1/subscription/";
const SUBSCRIBE_ENDPOINT = `${SUBSCRIPTION_ENDPOINT}subscribe`;

const subscriptionRequestSchema = z.looseObject({ channelIds: z.array(z.string()) });
const isOwnRequest = createGuard(z.looseObject({ [OWN_REQUEST_MARKER_HEADER]: z.string() }));

// The text a fetch call is about to send. YouTube hands fetch a ready-made Request whose body it has gzipped, so
// the body is read off a copy and unpacked. Call it before the fetch, which consumes the original.
async function readRequestText(...[input, init]: Parameters<typeof fetch>) {
  const request = isRequest(input) ? input.clone() : new Request(input, init);
  const body = await request.blob();
  const isGzipped = request.headers.get("Content-Encoding") === GZIP_ENCODING;
  const stream = isGzipped ? body.stream().pipeThrough(new DecompressionStream(GZIP_ENCODING)) : body.stream();
  return new Response(stream).text();
}

function channelIdsFromRequest(requestText: string) {
  try {
    const parsed = subscriptionRequestSchema.safeParse(JSON.parse(requestText));
    return parsed.success ? parsed.data.channelIds : [];
  } catch {
    return [];
  }
}

interface MirrorFeedResponseParams {
  response: Response;
  requestNumber: number;
}

export default defineContentScript({
  matches: ["https://www.youtube.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    globalThis.__ytafFeedMessenger = feedMessenger;
    globalThis.__ytafHonorsSemiSubTags = SEMI_SUB_CONTRACT_VERSION;
    const ownerSignal = takeOverPage(INTERCEPTOR_SCRIPT_NAME);
    const originalFetch = fetch.bind(globalThis);
    let watchedRequestCount = 0;
    let newestMirroredRequest = 0;

    // Bodies can finish out of order; one older than what the monitor already has would undo it
    async function mirrorFeedResponse({ response, requestNumber }: MirrorFeedResponseParams) {
      const data: unknown = await response.clone().json();
      if (requestNumber < newestMirroredRequest) {
        return;
      }

      newestMirroredRequest = requestNumber;
      await feedMessenger.sendMessage("browseResponse", data);
    }

    globalThis.fetch = async (input, init) => {
      const url = isRequest(input) ? input.url : String(input);
      const isBrowse = url.includes(BROWSE_ENDPOINT) && !isOwnRequest(init?.headers);
      const isSubscription = url.includes(SUBSCRIPTION_ENDPOINT);
      // A newer copy wraps this one, which then only passes requests through
      const isWatchedRequest = !ownerSignal.aborted && (isBrowse || isSubscription);
      if (!isWatchedRequest) {
        return originalFetch(input, init);
      }

      const requestNumber = ++watchedRequestCount;
      const pendingRequestText = readRequestText(input, init).catch(() => "");
      const response = await originalFetch(input, init);
      const requestText = await pendingRequestText;
      const isSubscriptionsFeed = isBrowse && response.ok && requestText.includes(SUBSCRIPTIONS_BROWSE_ID);
      if (isSubscriptionsFeed) {
        mirrorFeedResponse({
          response,
          requestNumber
        }).catch(() => {});
      }

      const isSubscriptionChanged = isSubscription && response.ok;
      if (isSubscriptionChanged) {
        const channelIds = channelIdsFromRequest(requestText);
        if (channelIds.length === 0) {
          warnInDev("The subscription request names no channel, so its videos wait for the next feed response");
        }

        ytafChannel.sendMessage({
          type: "subscription-change",
          channelIds,
          isSubscribed: url.includes(SUBSCRIBE_ENDPOINT)
        });
      }

      return response;
    };
  }
});
