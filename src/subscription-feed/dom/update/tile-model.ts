import { z } from "@/shared/zod";
import { createGuard } from "@/shared/zod-guard";
import { contentFromTile, findRichItemIndex } from "@/subscription-feed/dom/rich-item";
import { GRID_SELECTOR, LEGACY_SHELF_SELECTOR, RICH_SHELF_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { InnerTubeRichItemContent, InnerTubeVideoRenderer } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { elementData, writeElementData } from "@/subscription-feed/utils/element-data";
import {
  isLockupViewModel,
  isRichGridData,
  isRichItemData,
  isRichShelfData,
  isShelfRenderer,
  isShortsLockupViewModel,
  isVideoRenderer
} from "@/subscription-feed/youtube-api/guards";
import { thumbnailSchema } from "@/subscription-feed/youtube-api/schemas-renderers";

import { mergeLockupViewModel, mutateLockupViewModelInPlace } from "./lockup-mutate-in-place";
import { createPictureClaim } from "./picture-claim";
import { findThumbnailImg } from "./thumbnail-locate";
import { lockupWithWatchProgress } from "./watch-progress";

// A video's data lives on its tile and again in the model behind it: the rich grid root, one or more
// rich shelves, and a legacy shelf's inner list. An update has to reach every copy, or YouTube re-rendering
// one later paints the old values.

interface ModelCopy {
  elHost: PolymerElement;
  path: string;
  content: InnerTubeRichItemContent;
}

function richModelCopies(videoId: string) {
  const copies: ModelCopy[] = [];
  for (const elHost of document.querySelectorAll<PolymerElement>(`${GRID_SELECTOR}, ${RICH_SHELF_SELECTOR}`)) {
    const { data } = elHost;
    const { contents = [] } = isRichGridData(data) || isRichShelfData(data) ? data : {};
    const iItem = findRichItemIndex({
      contents,
      videoId
    });
    const content = contents[iItem]?.richItemRenderer?.content;
    if (content) {
      copies.push({
        elHost,
        path: `data.contents.${iItem}.richItemRenderer.content`,
        content
      });
    }
  }
  return copies;
}

function legacyShelfModelCopies(videoId: string) {
  return [...document.querySelectorAll<PolymerElement>(LEGACY_SHELF_SELECTOR)].flatMap(elHost => {
    const { data } = elHost;
    if (!isShelfRenderer(data)) {
      return [];
    }

    return (["horizontalListRenderer", "gridRenderer"] as const).flatMap(listKey =>
      (data.content[listKey]?.items ?? []).flatMap((content, i) => {
        const { videoRenderer, gridVideoRenderer } = content;
        const isMatching = videoRenderer?.videoId === videoId || gridVideoRenderer?.videoId === videoId;
        return isMatching
          ? [
              {
                elHost,
                path: `data.content.${listKey}.items.${i}`,
                content
              }
            ]
          : [];
      })
    );
  });
}

const isThumbnailPresent = createGuard(
  z.looseObject({ thumbnail: z.looseObject({ thumbnails: z.array(thumbnailSchema) }) })
);

type MergeVideoRendererParams = Prettify<{
  existing: InnerTubeVideoRenderer;
  incoming: VideoSnapshot["rawRenderer"];
  isContentImagePreserveForced: boolean;
}>;

function mergeVideoRenderer({ existing, incoming, isContentImagePreserveForced }: MergeVideoRendererParams) {
  const isThumbnailKept = isContentImagePreserveForced && isVideoRenderer(incoming) && isThumbnailPresent(existing);
  // Keep the existing thumbnail so the in-flight <img> retains its decoded bytes.
  return isThumbnailKept
    ? {
        ...incoming,
        thumbnail: existing.thumbnail
      }
    : incoming;
}

type FreshRendererSlotParams = Prettify<{
  content: InnerTubeRichItemContent;
  rawRenderer: VideoSnapshot["rawRenderer"];
  isContentImagePreserveForced: boolean;
}>;

// The one slot of a tile's content that holds its renderer, and the fresh value for it. Null when the
// fresh renderer is of a kind the tile cannot show.
function freshRendererSlot({ content, rawRenderer, isContentImagePreserveForced }: FreshRendererSlotParams) {
  const { richGridMediaRenderer, lockupViewModel, shortsLockupViewModel, gridVideoRenderer, videoRenderer } = content;
  if (richGridMediaRenderer) {
    return {
      key: "richGridMediaRenderer",
      value: {
        ...richGridMediaRenderer,
        content: {
          ...richGridMediaRenderer.content,
          videoRenderer: rawRenderer
        }
      }
    };
  }

  const isLockupPair = isLockupViewModel(lockupViewModel) && isLockupViewModel(rawRenderer);
  if (isLockupPair) {
    return {
      key: "lockupViewModel",
      value: mergeLockupViewModel({
        existing: lockupViewModel,
        incoming: rawRenderer,
        isContentImagePreserveForced
      })
    };
  }

  const isShortsPair = isShortsLockupViewModel(shortsLockupViewModel) && isShortsLockupViewModel(rawRenderer);
  if (isShortsPair) {
    return {
      key: "shortsLockupViewModel",
      value: rawRenderer
    };
  }

  const existing = gridVideoRenderer ?? videoRenderer;
  if (!existing) {
    return null;
  }

  // A lockup in a classic slot fails the grid's schema, which stops every later poll, so it goes beside it.
  // Only the thumbnail list tells the kinds apart: a lockup may carry a `videoId` too.
  if (!isThumbnailPresent(rawRenderer)) {
    return {
      key: isLockupViewModel(rawRenderer) ? "lockupViewModel" : "shortsLockupViewModel",
      value: rawRenderer
    };
  }

  return {
    key: gridVideoRenderer ? "gridVideoRenderer" : "videoRenderer",
    value: mergeVideoRenderer({
      existing,
      incoming: rawRenderer,
      isContentImagePreserveForced
    })
  };
}

type SyncModelCopiesParams = Prettify<{
  fresh: VideoSnapshot;
  isContentImagePreserveForced: boolean;
}>;

export function syncModelCopies({ fresh, isContentImagePreserveForced }: SyncModelCopiesParams) {
  const { videoId, rawRenderer } = fresh;
  for (const { elHost, path, content } of [...richModelCopies(videoId), ...legacyShelfModelCopies(videoId)]) {
    const slot = freshRendererSlot({
      content,
      rawRenderer,
      isContentImagePreserveForced
    });
    if (slot) {
      elHost.set(`${path}.${slot.key}`, slot.value);
    }
  }
}

type WriteTileContentParams = Prettify<{
  elItem: HTMLElement;
  changed: object;
}>;

// Only a new `data` reference on the tile itself makes YouTube repaint it.
function writeTileContent({ elItem, changed }: WriteTileContentParams) {
  const data = elementData(elItem);
  if (!isRichItemData(data)) {
    return;
  }

  writeElementData({
    element: elItem,
    data: {
      ...data,
      content: {
        ...data.content,
        ...changed
      }
    }
  });
}

type RebuildTileParams = Prettify<{
  elItem: HTMLElement;
  fresh: VideoSnapshot;
  isContentImagePreserveForced?: boolean;
}>;

// Full rebuild: YouTube re-renders the tile from the fresh renderer, and every model copy follows.
export function rebuildTile({ elItem, fresh, isContentImagePreserveForced = false }: RebuildTileParams) {
  const { rawRenderer } = fresh;
  // YouTube is about to paint the fresh picture, so one still being crossfaded in is out of date.
  const elImg = findThumbnailImg(elItem);
  if (elImg) {
    createPictureClaim(elImg)();
  }

  const content = contentFromTile(elItem);
  const slot =
    content &&
    freshRendererSlot({
      content,
      rawRenderer,
      isContentImagePreserveForced: false
    });
  if (slot) {
    writeTileContent({
      elItem,
      changed: {
        [slot.key]: slot.value
      }
    });
  }

  // A legacy grid tile is bound to the renderer itself, without a content envelope.
  if (isVideoRenderer(elementData(elItem))) {
    writeElementData({
      element: elItem,
      data: rawRenderer
    });
  }

  syncModelCopies({
    fresh,
    isContentImagePreserveForced
  });
}

type MutateLockupModelParams = Prettify<{
  elItem: HTMLElement;
  fresh: VideoSnapshot;
  isContentImagePreserved: boolean;
}>;

// Updates every copy of a lockup without a repaint: the caller has already patched what the tile shows.
export function mutateLockupModel({ elItem, fresh, isContentImagePreserved }: MutateLockupModelParams) {
  const { videoId, rawRenderer, watchProgressPercent } = fresh;
  if (!isLockupViewModel(rawRenderer)) {
    return;
  }

  const incoming = lockupWithWatchProgress({
    lockup: rawRenderer,
    percent: watchProgressPercent
  });
  const contents = [contentFromTile(elItem), ...richModelCopies(videoId).map(({ content }) => content)];
  // The tile and the model often share one lockup object.
  for (const existing of new Set(contents.map(content => content?.lockupViewModel))) {
    if (isLockupViewModel(existing)) {
      mutateLockupViewModelInPlace({
        existing,
        incoming,
        isContentImagePreserved
      });
    }
  }
}

// The model is mutated in place, which paints nothing; a new reference makes YouTube repaint what changed
// and keep the loaded <img>.
export function repaintTileLockup(elItem: HTMLElement) {
  const lockup = contentFromTile(elItem)?.lockupViewModel;
  if (!lockup) {
    return;
  }

  writeTileContent({
    elItem,
    changed: {
      lockupViewModel: {
        ...lockup
      }
    }
  });
}
