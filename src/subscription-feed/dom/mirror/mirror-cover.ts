import { avatarUrlFromContent, thumbnailUrlFromContent, videoIdFromRichItem } from "@/subscription-feed/dom/rich-item";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { GRID_ITEM_SELECTOR } from "./mirror-constants";
import { avatarImgInItem, isInReflowZone, thumbnailContainerInItem } from "./mirror-elements";
import { addCoverOverlay, clearReflowImageCovers, prepareCoverHost } from "./mirror-overlay";

export { clearReflowImageCovers };

// Each tile node (ytd-rich-item-renderer) is stable but YouTube swaps its inner image containers on
// some rebinds, so the z-index:-1 overlay is pinned to the tile node, showing through only while the
// rebound image is briefly blank.
type PreCoverReflowImagesParams = Prettify<{
  newContents: Prettify<InnerTubeRichGridItem>[];
  newlyInsertedIds: Set<string>;
}>;

export function preCoverReflowImages({ newContents, newlyInsertedIds }: PreCoverReflowImagesParams) {
  const futureItems = newContents.filter(item => !!item.richItemRenderer);
  const elItems = [...document.querySelectorAll<HTMLElement>(GRID_ITEM_SELECTOR)];
  const coverUrls = new Set<string>();
  const coverableCount = Math.min(elItems.length, futureItems.length);
  for (const [i, elItem] of elItems.slice(0, coverableCount).entries()) {
    const futureItem = futureItems[i];
    const futureContent = futureItem?.richItemRenderer?.content;
    const isNotCoverable = !futureItem || !futureContent || !isInReflowZone(elItem);
    if (isNotCoverable) {
      continue;
    }

    const futureVideoId = videoIdFromRichItem(futureItem);
    if (futureVideoId && newlyInsertedIds.has(futureVideoId)) {
      continue;
    }

    const elThumbnail = thumbnailContainerInItem(elItem);
    const elAvatar = avatarImgInItem(elItem);
    const thumbnailUrl = thumbnailUrlFromContent(futureContent);
    const avatarUrl = avatarUrlFromContent(futureContent);
    const isImageCoverable = (!!elThumbnail && !!thumbnailUrl) || (!!elAvatar && !!avatarUrl);
    if (!isImageCoverable) {
      continue;
    }

    prepareCoverHost(elItem);
    const tileRect = elItem.getBoundingClientRect();
    if (elThumbnail && thumbnailUrl) {
      coverUrls.add(thumbnailUrl);
      const thumbnailRadius = getComputedStyle(elThumbnail).borderRadius;
      addCoverOverlay({
        elItem,
        url: thumbnailUrl,
        rect: elThumbnail.getBoundingClientRect(),
        tileRect,
        radius: thumbnailRadius
      });
    }

    if (elAvatar && avatarUrl) {
      coverUrls.add(avatarUrl);
      addCoverOverlay({
        elItem,
        url: avatarUrl,
        rect: elAvatar.getBoundingClientRect(),
        tileRect,
        radius: "50%"
      });
    }
  }
  return coverUrls;
}
