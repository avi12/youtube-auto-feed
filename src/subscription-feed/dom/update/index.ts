import { isInViewport } from "@/subscription-feed/dom/animations";
import { cancelLazyUpdate, scheduleLazyUpdate } from "@/subscription-feed/dom/lazy/lazy-update";
import { CHANNEL_TRAILER_SELECTOR, GRID_VIDEO_SELECTOR, RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { SnapshotPair } from "@/subscription-feed/types/video";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

import { applyUpdateUnlessHovered, type TileUpdate } from "./apply-targeted";

const VIDEO_ELEMENT_SELECTOR = `${RICH_ITEM_SELECTOR}, ${GRID_VIDEO_SELECTOR}, ${CHANNEL_TRAILER_SELECTOR}`;

function videoElementsById() {
  const elementsById = new Map<string, HTMLElement[]>();
  for (const elItem of document.querySelectorAll<HTMLElement>(VIDEO_ELEMENT_SELECTOR)) {
    const videoId = videoIdFromElement(elItem);
    if (videoId) {
      elementsById.set(videoId, [...(elementsById.get(videoId) ?? []), elItem]);
    }
  }
  return elementsById;
}

function applyOrScheduleUpdate(update: Prettify<TileUpdate>) {
  if (isInViewport(update.elItem)) {
    cancelLazyUpdate(update.elItem);
    return applyUpdateUnlessHovered(update);
  }

  scheduleLazyUpdate(update);
  return false;
}

// Metadata-only poll: one DOM walk shared across many videos. Returns the ids whose update landed
// in the DOM now; deferred (lazy) and element-less updates are excluded so the caller can keep the
// previous snapshot and re-detect them on the next poll.
export function batchUpdateVideosInDom(changes: Prettify<SnapshotPair>[]) {
  const appliedVideoIds = new Set<string>();
  const elementsById = videoElementsById();
  for (const { previous, fresh } of changes) {
    for (const elItem of elementsById.get(fresh.videoId) ?? []) {
      const isAppliedNow = applyOrScheduleUpdate({
        elItem,
        previous,
        fresh
      });
      if (isAppliedNow) {
        appliedVideoIds.add(fresh.videoId);
      }
    }
  }
  return appliedVideoIds;
}
