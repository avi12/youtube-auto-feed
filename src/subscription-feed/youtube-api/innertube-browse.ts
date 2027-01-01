// The subscriptions feed used to be readable by re-fetching the feed page and scraping the
// ytInitialData out of its HTML. YouTube now resolves the signed-in identity for that request from
// headers a page fetch cannot carry, so on a brand account it answers with the default account's
// feed - which has no subscriptions - and the scrape yields nothing at all. Asking InnerTube
// directly is what the page itself does.

import { SUBSCRIPTIONS_BROWSE_ID } from "@/shared/innertube-requests";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { InnerTubeEndpoint, postInnerTube } from "./innertube-request";

type FetchSubscriptionsBrowseParams = Prettify<{
  signal: AbortSignal;
}>;

export async function fetchSubscriptionsBrowse({ signal }: FetchSubscriptionsBrowseParams) {
  return postInnerTube({
    endpoint: InnerTubeEndpoint.Browse,
    payload: {
      browseId: SUBSCRIPTIONS_BROWSE_ID
    },
    signal
  });
}
