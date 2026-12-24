import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/mirror/mirror-constants";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { elementData } from "@/subscription-feed/utils/element-data";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";
import { isVideoRenderer } from "@/subscription-feed/youtube-api/guards";

type ElementMatchesVideoIdParams = Prettify<{
  elItem: HTMLElement;
  videoId: string;
}>;

function elementMatchesVideoId({ elItem, videoId }: ElementMatchesVideoIdParams) {
  if (elItem.tagName === "YTD-RICH-ITEM-RENDERER") {
    return videoIdFromElement(elItem) === videoId;
  }

  const gridVideoData = elementData(elItem);
  return isVideoRenderer(gridVideoData) && gridVideoData.videoId === videoId;
}

export function findItemElements(videoId: string) {
  const elRichItems = document.querySelectorAll<HTMLElement>(RICH_ITEM_SELECTOR);
  const elGridVideos = document.querySelectorAll<HTMLElement>("ytd-grid-video-renderer");
  return [...elRichItems, ...elGridVideos].filter(elItem =>
    elementMatchesVideoId({
      elItem,
      videoId
    })
  );
}
