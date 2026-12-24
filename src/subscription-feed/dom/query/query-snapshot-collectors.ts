import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/mirror/mirror-constants";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { elementData } from "@/subscription-feed/utils/element-data";
import { isRichShelfRenderer, isShelfRenderer, isVideoRenderer } from "@/subscription-feed/youtube-api/guards";
import { parseRenderer } from "@/subscription-feed/youtube-api/parse-video";

import { addRichItemToSnapshot } from "./query-snapshot-parse";

export function collectRichShelfVideos(snapshot: Map<string, Prettify<VideoSnapshot>>) {
  for (const elShelf of document.querySelectorAll<HTMLElement>("ytd-rich-shelf-renderer")) {
    const shelfData = elementData(elShelf);
    const sectionTitle = isRichShelfRenderer(shelfData) ? (shelfData.title?.runs?.[0]?.text ?? "") : "";
    for (const elItem of elShelf.querySelectorAll<HTMLElement>(RICH_ITEM_SELECTOR)) {
      addRichItemToSnapshot({
        elItem,
        sectionTitle,
        bandIndex: 0,
        snapshot
      });
    }
  }
}

export function collectLegacyShelfVideos(snapshot: Map<string, Prettify<VideoSnapshot>>) {
  for (const elShelf of document.querySelectorAll<HTMLElement>("ytd-shelf-renderer")) {
    const shelfData = elementData(elShelf);
    const sectionTitle = isShelfRenderer(shelfData) ? (shelfData.title?.runs?.[0]?.text ?? "") : "";
    for (const elItem of elShelf.querySelectorAll("ytd-grid-video-renderer")) {
      const rawRenderer = elementData(elItem);
      if (!isVideoRenderer(rawRenderer)) {
        continue;
      }

      const videoSnapshot = parseRenderer({
        renderer: rawRenderer,
        sectionTitle,
        bandIndex: 0
      });
      if (!videoSnapshot || snapshot.has(videoSnapshot.videoId)) {
        continue;
      }

      snapshot.set(videoSnapshot.videoId, videoSnapshot);
    }
  }
}
