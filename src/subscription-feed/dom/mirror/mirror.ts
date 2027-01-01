import { finishAll } from "@/subscription-feed/dom/animations";
import { readFeedGrid } from "@/subscription-feed/dom/feed-grid";
import { markVideosAsNew, withNewBadges } from "@/subscription-feed/dom/new-badge/new-badge";
import { thumbnailUrlFromRichItem, videoIdFromRichItem } from "@/subscription-feed/dom/rich-item";
import { isAnimationsEnabled } from "@/subscription-feed/settings-state";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { composeNewContents, isSameContents, videoEntries, videoIdsIn, withoutUnsubscribedVideos } from "./mirror-band";
import { setContentsWithFlip } from "./mirror-flip";
import { awaitImagesReady, repaintInsertedThumbnails } from "./mirror-images";
import { alignOpenMenuToItsVideo } from "./mirror-open-menu";
import { dropLeftChannelShelfVideos, requestShelfPrune } from "./mirror-shelf-prune";
import { mirrorSemiSubscribedShelfVideos } from "./mirror-shelf-semi-sub";

type MirrorFromApiParams = Prettify<{
  apiContents: Prettify<InnerTubeRichGridItem>[];
  hiddenVideoIds: Set<string>;
  signal: AbortSignal;
}>;

// The feed on screen stands in for the response, so a channel the user just left is gone before any
// request is made.
export async function dropUnsubscribedVideos({ signal }: { signal: AbortSignal }) {
  const grid = readFeedGrid();
  if (!grid || grid.contents.length === 0) {
    return;
  }

  requestShelfPrune({
    apiContents: [...grid.contents],
    signal
  });
  await finishAll([
    dropLeftChannelShelfVideos({ signal }),
    writeGridContents({
      ...grid,
      composedContents: withoutUnsubscribedVideos(grid.contents),
      signal
    })
  ]);
}

export async function mirrorFromApi({ apiContents, hiddenVideoIds, signal }: MirrorFromApiParams) {
  const grid = readFeedGrid();
  if (!grid || grid.contents.length === 0) {
    return;
  }

  // Removal spans every band (Latest plus rich shelves); the inline reflow below only handles Latest,
  // so reconcile the shelves here, in step with the grid. The subscription prune only starts here: its guide
  // and oEmbed lookups must not stall the inline reflow, and it queues its own write once it has them.
  requestShelfPrune({
    apiContents,
    signal
  });
  const shelfWrites = mirrorSemiSubscribedShelfVideos({
    apiContents,
    hiddenVideoIds,
    signal
  });

  const listedContents = withoutUnsubscribedVideos(
    composeNewContents({
      apiContents,
      currentContents: grid.contents
    })
  );
  const gridWrite = writeGridContents({
    ...grid,
    // YouTube Semi-Subscribe hides these on purpose, so they skip the grace a briefly missing video gets.
    composedContents:
      hiddenVideoIds.size === 0
        ? listedContents
        : listedContents.filter(item => !hiddenVideoIds.has(videoIdFromRichItem(item) ?? "")),
    signal
  });
  await finishAll([shelfWrites, gridWrite]);
}

type WriteGridContentsParams = Prettify<{
  elGrid: PolymerElement;
  contents: Prettify<InnerTubeRichGridItem>[];
  composedContents: Prettify<InnerTubeRichGridItem>[];
  signal: AbortSignal;
}>;

// The animated write comes frames after the contents were composed. YouTube may have appended a page or put
// other contents there by then, which writing would undo, so the pass is dropped and the next poll composes anew.
async function writeGridContents({
  elGrid,
  contents: currentContents,
  composedContents,
  signal
}: WriteGridContentsParams) {
  const previousInlineIds = videoIdsIn(currentContents);
  markVideosAsNew({
    contents: composedContents,
    previousInlineIds
  });

  const newContents = withNewBadges(composedContents);
  // A pass that only added or lapsed a badge leaves the band itself untouched, so it skips the entrance
  // animation, the removal ghosts and the thumbnail wait.
  const isBandUntouched = isSameContents({
    contents: currentContents,
    otherContents: composedContents
  });
  if (isBandUntouched) {
    if (newContents !== currentContents) {
      elGrid.set("data.contents", newContents);
    }

    return;
  }

  const newEntries = videoEntries(composedContents).filter(({ videoId }) => !previousInlineIds.has(videoId));
  const newlyInsertedIds = new Set(newEntries.map(entry => entry.videoId));
  if (!isAnimationsEnabled()) {
    elGrid.set("data.contents", newContents);
    alignOpenMenuToItsVideo();
    repaintInsertedThumbnails({
      newlyInsertedIds,
      signal
    }).catch(() => {});
    return;
  }

  const composedFrom = [...currentContents];
  function isWriteWanted() {
    const grid = readFeedGrid();
    return (
      !signal.aborted &&
      grid?.elGrid === elGrid &&
      isSameContents({
        contents: grid.contents,
        otherContents: composedFrom
      })
    );
  }

  await awaitImagesReady({
    imageUrls: newEntries.map(({ item }) => thumbnailUrlFromRichItem(item)).filter(Boolean),
    signal
  });

  if (!isWriteWanted()) {
    return;
  }

  await setContentsWithFlip({
    elGrid,
    newContents,
    newlyInsertedIds,
    isWriteWanted,
    signal
  });
}
