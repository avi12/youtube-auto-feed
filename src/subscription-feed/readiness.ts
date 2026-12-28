import { createGuard } from "@/shared/zod-guard";

import { readFeedGrid } from "./dom/feed-grid";
import {
  CHANNEL_TRAILER_SELECTOR,
  GRID_ITEM_SELECTOR,
  GRID_VIDEO_SELECTOR,
  RICH_ITEM_SELECTOR,
  RICH_SHELF_SELECTOR
} from "./dom/selectors";
import { elementData } from "./utils/element-data";
import { isChannelVideoPlayerRenderer, isRichItemData } from "./youtube-api/guards";
import { gridVideoDataSchema } from "./youtube-api/schemas";

const isGridVideoData = createGuard(gridVideoDataSchema);

export function isDomContentReady() {
  const elRichItems = [
    document.querySelector(RICH_SHELF_SELECTOR)?.querySelector(RICH_ITEM_SELECTOR),
    ...document.querySelectorAll(GRID_ITEM_SELECTOR)
  ];
  const isRichItemHydrated = elRichItems.some(elItem => !!elItem && isRichItemData(elementData(elItem)));
  if (isRichItemHydrated) {
    return true;
  }

  const isGridFilled = !!readFeedGrid()?.contents.length;
  if (isGridFilled) {
    return true;
  }

  const elGridVideo = document.querySelector(GRID_VIDEO_SELECTOR);
  return !!elGridVideo && isGridVideoData(elementData(elGridVideo));
}

// Readiness for the page-agnostic metadata updater: the subscriptions/rich grid is hydrated, or a
// channel-page trailer is. Pages with nothing updatable (search, watch) stay not-ready, so the light
// monitor never starts there and never fetches HTML it cannot use.
export function isGenericContentReady() {
  const elTrailer = document.querySelector(CHANNEL_TRAILER_SELECTOR);
  return isDomContentReady() || (!!elTrailer && isChannelVideoPlayerRenderer(elementData(elTrailer)));
}
