import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/mirror/mirror-constants";
import { videoIdFromRichItem } from "@/subscription-feed/dom/rich-item";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import { elementData } from "@/subscription-feed/utils/element-data";
import { isRichShelfData } from "@/subscription-feed/youtube-api/guards";
import { richItemDataSchema } from "@/subscription-feed/youtube-api/schemas";

function waitForPolymerToFinishRendering() {
  return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

export async function normalizeCollapsedShelfRows() {
  const trimmedVideoIds = new Set<string>();
  for (const elShelf of document.querySelectorAll<PolymerElement>("ytd-rich-shelf-renderer")) {
    if (!isRichShelfData(elShelf.data)) {
      continue;
    }

    const isCollapsedShelf = elShelf.data.isExpanded === false;
    if (!isCollapsedShelf) {
      continue;
    }

    await waitForPolymerToFinishRendering();

    const elItems = [...elShelf.querySelectorAll<HTMLElement>(RICH_ITEM_SELECTOR)];
    const visibleItems = elItems.filter(elItem => elItem.offsetWidth > 0);
    const [elFirstVisibleItem] = visibleItems;
    if (!elFirstVisibleItem) {
      continue;
    }

    const firstRowTop = Math.round(elFirstVisibleItem.getBoundingClientRect().top);
    const overflowItems = visibleItems.filter(elItem => Math.round(elItem.getBoundingClientRect().top) !== firstRowTop);
    if (overflowItems.length === 0) {
      continue;
    }

    const overflowVideoIds = new Set(
      overflowItems.flatMap(elItem => {
        const itemDataParsed = richItemDataSchema.safeParse(elementData(elItem));
        if (!itemDataParsed.success) {
          return [];
        }

        const videoId = videoIdFromRichItem(itemDataParsed.data);
        return videoId ? [videoId] : [];
      })
    );

    const { contents: currentContents = [] } = elShelf.data;
    const normalizedContents = currentContents.filter(item => {
      const videoId = videoIdFromRichItem(item);
      const isOverflowItem = !!videoId && overflowVideoIds.has(videoId);
      if (isOverflowItem) {
        trimmedVideoIds.add(videoId);
        return false;
      }

      return true;
    });

    elShelf.set("data.contents", normalizedContents);
  }
  return trimmedVideoIds;
}
