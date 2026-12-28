import { collectAllVideoSnapshots } from "./collect-all-videos";
import { fetchSubscriptionsBrowse } from "./innertube-browse";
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

// global ytInitialData freezes at page load and goes stale across SPA nav; re-fetch the page HTML.
async function fetchInitialData(path: string) {
  const response = await fetch(path, { credentials: "include" }).catch(() => null);
  if (!response?.ok) {
    return null;
  }

  const html = await response.text().catch(() => null);
  return html ? parseInitialData(html) : null;
}

// InnerTube is asked first: it is the only route that carries the signed-in identity, and on a brand
// account re-fetching the feed page answers for the default account instead - a feed with no
// subscriptions, which parses to nothing. The page scrape stays as a fallback for the case where the
// signing material is unavailable.
export async function fetchInitialVideos() {
  return (
    browseResultFrom(await fetchSubscriptionsBrowse()) ??
    browseResultFrom(await fetchInitialData("/feed/subscriptions"))
  );
}

// Page-agnostic metadata source: re-fetch whatever page is open and deep-collect every video in it.
export async function fetchPageVideos() {
  const data = await fetchInitialData(location.pathname + location.search);
  if (!data) {
    return null;
  }

  const snapshots = collectAllVideoSnapshots(data);
  return snapshots.length > 0 ? snapshots : null;
}
