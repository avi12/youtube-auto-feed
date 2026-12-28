import { isInViewport } from "@/subscription-feed/dom/animations";
import {
  avatarUrlFromContent,
  contentFromTile,
  thumbnailUrlFromContent,
  videoIdFromRichItem
} from "@/subscription-feed/dom/rich-item";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { isImagePainted, paintBackground } from "./mirror-images";
import {
  avatarImgInItem,
  gridTiles,
  gridTilesShowing,
  isInReflowZone,
  thumbnailContainerInItem,
  thumbnailImgsInItem
} from "./mirror-tiles";

// Isolated stacking context so z-index:-1 overlays stay behind this tile, not behind its neighbours.
function prepareCoverHost(elItem: HTMLElement) {
  if (getComputedStyle(elItem).position === "static") {
    elItem.style.position = "relative";
  }

  elItem.style.isolation = "isolate";
  elItem.dataset.ytafCoverHost = "1";
}

type CoverTileParams = Prettify<{
  elItem: HTMLElement;
  thumbnailUrl: string;
  avatarUrl: string;
}>;

// Each tile node (ytd-rich-item-renderer) is stable but YouTube swaps its inner image containers on
// some rebinds, so the z-index:-1 overlay is pinned to the tile node, showing through only while the
// rebound image is briefly blank.
function coverTile({ elItem, thumbnailUrl, avatarUrl }: CoverTileParams) {
  const elThumbnail = thumbnailContainerInItem(elItem);
  const covers = [
    {
      elImage: elThumbnail,
      url: thumbnailUrl,
      radius: elThumbnail ? getComputedStyle(elThumbnail).borderRadius : ""
    },
    {
      elImage: avatarImgInItem(elItem),
      url: avatarUrl,
      radius: "50%"
    }
  ];
  const tileRect = elItem.getBoundingClientRect();
  return covers.flatMap(({ elImage, url, radius }) => {
    const rect = elImage?.getBoundingClientRect();
    if (!rect?.width || !url) {
      return [];
    }

    prepareCoverHost(elItem);
    const elOverlay = document.createElement("div");
    elOverlay.dataset.ytafCoverOverlay = "1";
    const { style } = elOverlay;
    style.position = "absolute";
    style.left = `${rect.left - tileRect.left}px`;
    style.top = `${rect.top - tileRect.top}px`;
    style.width = `${rect.width}px`;
    style.height = `${rect.height}px`;
    style.borderRadius = radius;
    style.zIndex = "-1";
    style.pointerEvents = "none";
    paintBackground({
      elTarget: elOverlay,
      url
    });
    elItem.append(elOverlay);
    return [
      {
        elOverlay,
        url
      }
    ];
  });
}

type PreCoverReflowImagesParams = Prettify<{
  newContents: Prettify<InnerTubeRichGridItem>[];
  newlyInsertedIds: Set<string>;
}>;

export function preCoverReflowImages({ newContents, newlyInsertedIds }: PreCoverReflowImagesParams) {
  const futureItems = newContents.filter(item => !!item.richItemRenderer);
  const covers = gridTiles().flatMap((elItem, i) => {
    const futureItem = futureItems[i];
    const futureContent = futureItem?.richItemRenderer?.content;
    const isSkipped = !isInReflowZone(elItem) || newlyInsertedIds.has(videoIdFromRichItem(futureItem) ?? "");
    if (!futureContent || isSkipped) {
      return [];
    }

    return coverTile({
      elItem,
      thumbnailUrl: thumbnailUrlFromContent(futureContent),
      avatarUrl: avatarUrlFromContent(futureContent)
    });
  });
  return [...new Set(covers.map(cover => cover.url))];
}

// New tiles slide in via the entrance animation, which preCoverReflowImages skips, so they get their
// preloaded thumbnail as an overlay to bridge the gap while the real <img> decodes.
export function coverNewlyInsertedTiles(newlyInsertedIds: Set<string>) {
  for (const elItem of gridTilesShowing(newlyInsertedIds).filter(isInViewport)) {
    const content = contentFromTile(elItem);
    const covers = coverTile({
      elItem,
      thumbnailUrl: content ? thumbnailUrlFromContent(content) : "",
      avatarUrl: ""
    });
    const elImgs = thumbnailImgsInItem(elItem);
    for (const { elOverlay } of covers) {
      if (elImgs.some(isImagePainted)) {
        elOverlay.remove();
        continue;
      }

      for (const elImg of elImgs) {
        elImg.addEventListener("load", () => elOverlay.remove(), { once: true });
      }
    }
  }
}

export function clearReflowImageCovers() {
  for (const elOverlay of document.querySelectorAll("[data-ytaf-cover-overlay]")) {
    elOverlay.remove();
  }

  for (const elItem of document.querySelectorAll<HTMLElement>("[data-ytaf-cover-host]")) {
    elItem.style.position = "";
    elItem.style.isolation = "";
    elItem.style.zIndex = "";
    delete elItem.dataset.ytafCoverHost;
  }
}
