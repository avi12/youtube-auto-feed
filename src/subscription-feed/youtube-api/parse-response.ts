import { warnInDev } from "@/shared/warn-in-dev";
import type {
  InnerTubeBrowseResponse,
  InnerTubeRichGridItem,
  InnerTubeRichItemContent
} from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";

import { isInnerTubeBrowseResponse } from "./guards";
import { parseRichItemContent } from "./parse-video";

type RichSectionContent = NonNullable<InnerTubeRichGridItem["richSectionRenderer"]>["content"];

function tabContentFrom(data: Prettify<InnerTubeBrowseResponse>) {
  return data.contents.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content;
}

// A legacy shelf without any videos is only the header of the videos after it.
function shelfContents({ richShelfRenderer, shelfRenderer }: Prettify<RichSectionContent>) {
  if (richShelfRenderer) {
    return richShelfRenderer.contents.map(({ richItemRenderer }) => richItemRenderer?.content ?? {});
  }

  const { horizontalListRenderer, gridRenderer } = shelfRenderer?.content ?? {};
  const items = horizontalListRenderer?.items ?? gridRenderer?.items ?? [];
  return items.map(({ videoRenderer, gridVideoRenderer }) => ({ videoRenderer: videoRenderer ?? gridVideoRenderer }));
}

function* feedContents(data: Prettify<InnerTubeBrowseResponse>) {
  for (const { richSectionRenderer, richItemRenderer } of tabContentFrom(data)?.richGridRenderer?.contents ?? []) {
    if (richSectionRenderer) {
      yield* shelfContents(richSectionRenderer.content);
    } else if (richItemRenderer) {
      yield richItemRenderer.content;
    }
  }
}

// Older feeds use sectionListRenderer instead of richGridRenderer
function* legacyFeedContents(data: Prettify<InnerTubeBrowseResponse>) {
  for (const { itemSectionRenderer } of tabContentFrom(data)?.sectionListRenderer?.contents ?? []) {
    for (const section of itemSectionRenderer?.contents ?? []) {
      yield* shelfContents(section);
    }
  }
}

// A video listed in two bands (Latest and a shelf) can report different progress per copy, and
// YouTube serves the stale one first as often as not. The kept snapshot speaks for every tile of
// the video, so it takes the furthest progress any copy reports.
function collectSnapshots(contents: Iterable<Prettify<InnerTubeRichItemContent>>) {
  const snapshotById = new Map<string, Prettify<VideoSnapshot>>();
  // One malformed renderer ends the walk; what was read before it still counts
  try {
    for (const content of contents) {
      const snapshot = parseRichItemContent(content);
      if (!snapshot) {
        continue;
      }

      const kept = snapshotById.get(snapshot.videoId) ?? snapshot;
      const percents = [kept, snapshot].flatMap(({ watchProgressPercent }) => watchProgressPercent ?? []);
      snapshotById.set(snapshot.videoId, {
        ...kept,
        watchProgressPercent: percents.length > 0 ? Math.max(...percents) : null
      });
    }
  } catch {}
  return [...snapshotById.values()];
}

export function browseResultFrom(response: unknown) {
  if (!isInnerTubeBrowseResponse(response)) {
    if (response) {
      warnInDev("The feed response does not match its schema, so the feed is not updated");
    }

    return null;
  }

  const feedSnapshots = collectSnapshots(feedContents(response));
  const snapshots = feedSnapshots.length > 0 ? feedSnapshots : collectSnapshots(legacyFeedContents(response));
  if (snapshots.length === 0) {
    warnInDev("The feed response holds no readable video, so the feed is not updated");
    return null;
  }

  const { contents = [], yssHiddenVideoIds } = tabContentFrom(response)?.richGridRenderer ?? {};
  return {
    snapshots,
    // The mirror walks raw contents to keep richSectionRenderer wrapping that flat snapshots would lose.
    apiContents: contents,
    hiddenVideoIds: new Set(yssHiddenVideoIds)
  };
}
