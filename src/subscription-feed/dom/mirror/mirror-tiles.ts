import { isInViewport, nextFrame } from "@/subscription-feed/dom/animations";
import { GRID_ITEM_SELECTOR, LOCKUP_SELECTOR, RICH_SHELF_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { isPolymerElement } from "@/subscription-feed/utils/polymer";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";
import { isRichShelfData } from "@/subscription-feed/youtube-api/guards";
import { textFromInnerTubeText } from "@/subscription-feed/youtube-api/renderer-fields";

import { videoIdsIn } from "./mirror-band";
import { REBIND_FRAME_POLL_MAX, REBIND_MICROTASK_POLL_MAX } from "./mirror-constants";

const REFLOW_MARGIN_BELOW_PX = 1200;
const THUMBNAIL_SELECTOR = "yt-thumbnail-view-model, ytd-thumbnail";

export function gridTiles() {
  return [...document.querySelectorAll<HTMLElement>(GRID_ITEM_SELECTOR)];
}

export function gridTilesShowing(videoIds: Set<string>) {
  return videoIds.size === 0 ? [] : gridTiles().filter(elItem => videoIds.has(videoIdFromElement(elItem) ?? ""));
}

export function isInReflowZone(elItem: HTMLElement) {
  const { bottom, top } = elItem.getBoundingClientRect();
  return bottom > 0 && top < innerHeight + REFLOW_MARGIN_BELOW_PX;
}

export function reflowZoneTiles() {
  return gridTiles().filter(isInReflowZone);
}

export function findRemovedViewportTiles(newContents: Prettify<InnerTubeRichGridItem>[]) {
  const newVideoIds = videoIdsIn(newContents);
  return gridTiles().filter(elItem => {
    const videoId = isInViewport(elItem) && videoIdFromElement(elItem);
    return !!videoId && !newVideoIds.has(videoId);
  });
}

function isAnyTilePending(videoIds: Set<string>) {
  return new Set(gridTilesShowing(videoIds).map(videoIdFromElement)).size < videoIds.size;
}

type AwaitInsertedTilesParams = Prettify<{
  newlyInsertedIds: Set<string>;
  onFrame?: () => void;
}>;

// Polymer debounces its dom-repeat rebind across microtasks, then frames.
export async function awaitInsertedTiles({ newlyInsertedIds, onFrame }: AwaitInsertedTilesParams) {
  for (let i = 0; i < REBIND_MICROTASK_POLL_MAX && isAnyTilePending(newlyInsertedIds); i++) {
    await Promise.resolve();
  }
  for (let i = 0; i < REBIND_FRAME_POLL_MAX && isAnyTilePending(newlyInsertedIds); i++) {
    await nextFrame();
    onFrame?.();
  }
}

function lockupRootInItem(elItem: HTMLElement) {
  const elLockup = elItem.querySelector<HTMLElement>(LOCKUP_SELECTOR);
  return elLockup?.shadowRoot ?? elLockup ?? elItem;
}

export function thumbnailContainerInItem(elItem: HTMLElement) {
  return lockupRootInItem(elItem).querySelector<HTMLElement>(THUMBNAIL_SELECTOR);
}

export function avatarImgInItem(elItem: HTMLElement) {
  return lockupRootInItem(elItem).querySelector<HTMLImageElement>("yt-decorated-avatar-view-model img");
}

// Scoped to the thumbnail containers so the channel avatar is never repainted with a video URL.
export function thumbnailImgsInItem(elItem: HTMLElement) {
  const lockupShadowRoot = elItem.querySelector(LOCKUP_SELECTOR)?.shadowRoot;
  return [elItem, ...(lockupShadowRoot ? [lockupShadowRoot] : [])]
    .flatMap(searchRoot => [...searchRoot.querySelectorAll<HTMLElement>(THUMBNAIL_SELECTOR)])
    .flatMap(elContainer => {
      const containerRoot = elContainer.shadowRoot ?? elContainer;
      const elYtImages = [...containerRoot.querySelectorAll("yt-image")];
      return [
        ...containerRoot.querySelectorAll("img"),
        ...elYtImages.flatMap(elYtImage => elYtImage.shadowRoot?.querySelector("img") ?? [])
      ];
    });
}

export function usableShelves() {
  return [...document.querySelectorAll(RICH_SHELF_SELECTOR)].flatMap(elShelf =>
    isPolymerElement(elShelf) && isRichShelfData(elShelf.data)
      ? [
          {
            elShelf,
            title: textFromInnerTubeText(elShelf.data.title),
            contents: elShelf.data.contents ?? []
          }
        ]
      : []
  );
}
