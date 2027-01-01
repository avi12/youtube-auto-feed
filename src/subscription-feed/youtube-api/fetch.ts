import type { Prettify } from "@/subscription-feed/types/prettify";

import { collectAllVideoSnapshots } from "./collect-all-videos";
import { fetchSubscriptionsBrowse } from "./innertube-browse";
import { sendOwnRequest } from "./own-request";
import { browseResultFrom } from "./parse-response";

function parseInitialData(html: string) {
  const initialDataJson = /var ytInitialData = (.+?);<\/script>/s.exec(html)?.[1];
  if (!initialDataJson) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(initialDataJson);
    return parsed;
  } catch {
    return null;
  }
}

type FetchVideosParams = Prettify<{
  signal: AbortSignal;
}>;

type FetchInitialDataParams = Prettify<
  FetchVideosParams & {
    path: string;
  }
>;

// global ytInitialData freezes at page load and goes stale across SPA nav; re-fetch the page HTML.
async function fetchInitialData({ path, signal }: FetchInitialDataParams) {
  const html = await sendOwnRequest({
    url: path,
    init: {
      credentials: "include"
    },
    read: async response => (response.ok ? response.text() : null),
    signal
  });
  return html ? parseInitialData(html) : null;
}

// InnerTube is asked first: it is the only route that carries the signed-in identity, and on a brand
// account re-fetching the feed page answers for the default account instead - a feed with no
// subscriptions, which parses to nothing. The page scrape stays as a fallback for the case where the
// signing material is unavailable.
export async function fetchInitialVideos({ signal }: FetchVideosParams) {
  return (
    browseResultFrom(await fetchSubscriptionsBrowse({ signal })) ??
    browseResultFrom(
      await fetchInitialData({
        path: "/feed/subscriptions",
        signal
      })
    )
  );
}

// Page-agnostic metadata source: re-fetch whatever page is open and deep-collect every video in it.
export async function fetchPageVideos({ signal }: FetchVideosParams) {
  const data = await fetchInitialData({
    path: location.pathname + location.search,
    signal
  });
  if (!data) {
    return null;
  }

  const snapshots = collectAllVideoSnapshots(data);
  return snapshots.length > 0 ? snapshots : null;
}
