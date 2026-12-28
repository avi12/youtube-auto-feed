import { markVideosAsNew, withNewBadges } from "@/subscription-feed/dom/new-badge/new-badge";
import { thumbnailUrlFromRichItem, videoIdFromRichItem } from "@/subscription-feed/dom/rich-item";
import { isAnimationsEnabled } from "@/subscription-feed/settings-state";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { isRichGridData } from "@/subscription-feed/youtube-api/guards";

import { collectInlineVideoIds, composeNewContents, isReferenceEqualArray } from "./mirror-compose";
import { GRID_SELECTOR } from "./mirror-constants";
import { findRemovedViewportTiles } from "./mirror-find-tiles";
import { setContentsWithFlip } from "./mirror-flip";
import { createRemovalGhosts } from "./mirror-ghosts";
import { alignOpenMenuToItsVideo } from "./mirror-open-menu";
import { pruneUnsubscribedShelfVideos } from "./mirror-shelf-prune";
import { mirrorSemiSubscribedShelfVideos } from "./mirror-shelf-semi-sub";
import { awaitImagesReady, repaintInsertedThumbnails } from "./mirror-thumbnails";
import { withoutUnsubscribedVideos } from "./mirror-unsubscribed";

type MirrorFromApiParams = Prettify<{
  apiContents: Prettify<InnerTubeRichGridItem>[];
  hiddenVideoIds: Set<string>;
  isInitialLoad: boolean;
}>;

function readFeedGrid() {
  const elGrid = document.querySelector<PolymerElement>(GRID_SELECTOR);
  if (!elGrid || !isRichGridData(elGrid.data)) {
    return null;
  }

  const { contents: currentContents = [] } = elGrid.data;
  return currentContents.length > 0
    ? {
        elGrid,
        currentContents
      }
    : null;
}

// The feed on screen stands in for the response, so a channel the user just left is gone before any
// request is made.
export async function dropUnsubscribedVideos() {
  const grid = readFeedGrid();
  if (!grid) {
    return;
  }

  pruneUnsubscribedShelfVideos(grid.currentContents).catch(() => {});
  await writeGridContents({
    ...grid,
    composedContents: withoutUnsubscribedVideos(grid.currentContents),
    isInitialLoad: false
  });
}

export async function mirrorFromApi({ apiContents, hiddenVideoIds, isInitialLoad }: MirrorFromApiParams) {
  const grid = readFeedGrid();
  if (!grid) {
    return;
  }

  const { elGrid, currentContents } = grid;

  // Removal spans every band (Latest plus rich shelves); the inline reflow below only handles Latest,
  // so reconcile the shelves here. Runs before the unchanged-inline early return so a video that lives
  // only in a shelf is still pruned. Fire-and-forget: it awaits guide and oEmbed lookups, which must
  // not stall the synchronous inline reflow.
  mirrorSemiSubscribedShelfVideos({
    apiContents,
    hiddenVideoIds
  });
  pruneUnsubscribedShelfVideos(apiContents).catch(() => {});

  // YouTube Semi-Subscribe hides these on purpose, so they skip the grace a briefly missing video gets.
  const composedContents = withoutHiddenVideos({
    contents: withoutUnsubscribedVideos(
      composeNewContents({
        apiContents,
        currentContents
      })
    ),
    hiddenVideoIds
  });
  await writeGridContents({
    elGrid,
    currentContents,
    composedContents,
    isInitialLoad
  });
}

type WriteGridContentsParams = Prettify<{
  elGrid: PolymerElement;
  currentContents: Prettify<InnerTubeRichGridItem>[];
  composedContents: Prettify<InnerTubeRichGridItem>[];
  isInitialLoad: boolean;
}>;

async function writeGridContents({
  elGrid,
  currentContents,
  composedContents,
  isInitialLoad
}: WriteGridContentsParams) {
  const previousInlineIds = collectInlineVideoIds(currentContents);
  const { newlyInsertedIds, newThumbnailUrls } = collectNewlyInsertedTiles({
    newContents: composedContents,
    previousInlineIds
  });
  // The first pass mirrors the feed the page was served with; nothing in it arrived while the user was
  // reading, so that pass only records what the feed already held.
  markVideosAsNew({
    contents: composedContents,
    previousInlineIds,
    isBadgeable: !isInitialLoad
  });

  const newContents = withNewBadges(composedContents);
  // A pass that only added or lapsed a badge leaves the band itself untouched, so it skips the entrance
  // animation, the removal ghosts and the thumbnail wait.
  if (
    isReferenceEqualArray({
      left: currentContents,
      right: composedContents
    })
  ) {
    if (newContents !== currentContents) {
      elGrid.set("data.contents", newContents);
    }

    return;
  }

  repaintInsertedThumbnails(newlyInsertedIds).catch(() => {});

  if (!isAnimationsEnabled()) {
    elGrid.set("data.contents", newContents);
    alignOpenMenuToItsVideo();
  } else {
    await awaitImagesReady(newThumbnailUrls.values());
    const removalGhosts = createRemovalGhosts(findRemovedViewportTiles(newContents));
    await setContentsWithFlip({
      elGrid,
      newContents,
      newlyInsertedIds,
      newThumbnailUrls,
      removalGhosts
    });
  }
}

type CollectNewlyInsertedTilesParams = Prettify<{
  newContents: Prettify<InnerTubeRichGridItem>[];
  previousInlineIds: Set<string>;
}>;

function collectNewlyInsertedTiles({ newContents, previousInlineIds }: CollectNewlyInsertedTilesParams) {
  const newlyInsertedIds = new Set<string>();
  const newThumbnailUrls = new Map<string, string>();
  for (const item of newContents) {
    const videoId = videoIdFromRichItem(item);
    if (!videoId || previousInlineIds.has(videoId)) {
      continue;
    }

    newlyInsertedIds.add(videoId);
    const thumbnailUrl = thumbnailUrlFromRichItem(item);
    if (thumbnailUrl) {
      newThumbnailUrls.set(videoId, thumbnailUrl);
    }
  }
  return {
    newlyInsertedIds,
    newThumbnailUrls
  };
}

type WithoutHiddenVideosParams = Prettify<{
  contents: Prettify<InnerTubeRichGridItem>[];
  hiddenVideoIds: Set<string>;
}>;

function withoutHiddenVideos({ contents, hiddenVideoIds }: WithoutHiddenVideosParams) {
  if (hiddenVideoIds.size === 0) {
    return contents;
  }

  return contents.filter(item => !hiddenVideoIds.has(videoIdFromRichItem(item) ?? ""));
}
