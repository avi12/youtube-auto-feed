import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/mirror/mirror-constants";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

type PruneOrphanedDomItemsParams = Prettify<{
  elGridContents: HTMLElement;
  standaloneModelIds: Set<string>;
}>;

// Only a tile whose video is known can be judged. One that cannot be read is left alone: when YouTube
// changes how a tile holds its data, every tile reads as unknown and removing those would empty the feed.
export function pruneOrphanedDomItems({ elGridContents, standaloneModelIds }: PruneOrphanedDomItemsParams) {
  const seenDomIds = new Set<string>();
  for (const elItem of elGridContents.querySelectorAll(`:scope > ${RICH_ITEM_SELECTOR}`)) {
    const videoId = videoIdFromElement(elItem);
    if (!videoId) {
      continue;
    }

    const isOrphaned = !standaloneModelIds.has(videoId) || seenDomIds.has(videoId);
    if (isOrphaned) {
      elItem.remove();
      continue;
    }

    seenDomIds.add(videoId);
  }
}
