import { readFeedGrid } from "@/subscription-feed/dom/feed-grid";
import { videoIdFromRichItem } from "@/subscription-feed/dom/rich-item";
import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

export function cleanOrphanedGridItems() {
  const grid = readFeedGrid();
  const elGridContents = grid?.elGrid.querySelector<HTMLElement>("#contents");
  if (!grid || !elGridContents) {
    return;
  }

  const { elGrid, contents } = grid;
  const modelVideoIds = new Set<string>();
  const uniqueContents = contents.filter(item => {
    const videoId = videoIdFromRichItem(item);
    const isDuplicate = !!videoId && modelVideoIds.has(videoId);
    if (videoId) {
      modelVideoIds.add(videoId);
    }

    return !isDuplicate;
  });
  if (uniqueContents.length < contents.length) {
    elGrid.set("data.contents", uniqueContents);
  }

  pruneOrphanedDomItems({
    elGridContents,
    modelVideoIds
  });
  pruneOrphanedDomSections({
    elGridContents,
    contents
  });
}

// Only a tile whose video is known can be judged. One that cannot be read is left alone: when YouTube
// changes how a tile holds its data, every tile reads as unknown and removing those would empty the feed.
function pruneOrphanedDomItems({
  elGridContents,
  modelVideoIds
}: {
  elGridContents: HTMLElement;
  modelVideoIds: Set<string>;
}) {
  const seenDomIds = new Set<string>();
  for (const elItem of elGridContents.querySelectorAll(`:scope > ${RICH_ITEM_SELECTOR}`)) {
    const videoId = videoIdFromElement(elItem);
    if (!videoId) {
      continue;
    }

    const isOrphaned = !modelVideoIds.has(videoId) || seenDomIds.has(videoId);
    if (isOrphaned) {
      elItem.remove();
      continue;
    }

    seenDomIds.add(videoId);
  }
}

function pruneOrphanedDomSections({
  elGridContents,
  contents
}: {
  elGridContents: HTMLElement;
  contents: InnerTubeRichGridItem[];
}) {
  const sectionTitleCounts = new Map<string, number>();
  for (const { richSectionRenderer } of contents) {
    const { richShelfRenderer, shelfRenderer } = richSectionRenderer?.content ?? {};
    const sectionTitle = richShelfRenderer?.title?.runs?.[0]?.text || shelfRenderer?.title?.runs?.[0]?.text;
    if (sectionTitle) {
      sectionTitleCounts.set(sectionTitle, (sectionTitleCounts.get(sectionTitle) ?? 0) + 1);
    }
  }

  for (const elSection of elGridContents.querySelectorAll<HTMLElement>(":scope > ytd-rich-section-renderer")) {
    const sectionTitle = elSection.querySelector("#title")?.textContent?.trim() ?? "";
    const remainingInModel = sectionTitleCounts.get(sectionTitle) ?? 0;
    if (remainingInModel > 0) {
      sectionTitleCounts.set(sectionTitle, remainingInModel - 1);
      continue;
    }

    elSection.remove();
  }
}
