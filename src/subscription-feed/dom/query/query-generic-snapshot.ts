import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/mirror/mirror-constants";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { elementData } from "@/subscription-feed/utils/element-data";
import { isChannelVideoPlayerRenderer, isVideoRenderer } from "@/subscription-feed/youtube-api/guards";
import { parseChannelVideoPlayer, parseRenderer } from "@/subscription-feed/youtube-api/parse-video";

import { addRichItemToSnapshot } from "./query-snapshot-parse";

// Reads the metadata each video tile currently shows, document-wide and page-agnostic (grid lockups,
// legacy grid videos, the channel trailer). The page-agnostic metadata updater diffs fresh page data
// against this so it only patches tiles whose displayed metadata has actually drifted.
export function readGenericDomSnapshot() {
  const snapshot = new Map<string, Prettify<VideoSnapshot>>();

  for (const elItem of document.querySelectorAll<HTMLElement>(RICH_ITEM_SELECTOR)) {
    addRichItemToSnapshot({
      elItem,
      sectionTitle: "",
      bandIndex: 0,
      snapshot
    });
  }

  for (const elItem of document.querySelectorAll<HTMLElement>("ytd-grid-video-renderer")) {
    const renderer = elementData(elItem);
    if (!isVideoRenderer(renderer)) {
      continue;
    }

    const parsed = parseRenderer({
      renderer,
      sectionTitle: "",
      bandIndex: 0
    });
    if (parsed && !snapshot.has(parsed.videoId)) {
      snapshot.set(parsed.videoId, parsed);
    }
  }

  for (const elTrailer of document.querySelectorAll<HTMLElement>("ytd-channel-video-player-renderer")) {
    const player = elementData(elTrailer);
    if (!isChannelVideoPlayerRenderer(player)) {
      continue;
    }

    const parsed = parseChannelVideoPlayer(player);
    if (parsed && !snapshot.has(parsed.videoId)) {
      snapshot.set(parsed.videoId, parsed);
    }
  }

  return snapshot;
}
