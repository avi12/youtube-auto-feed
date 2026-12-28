import { readFeedGrid } from "@/subscription-feed/dom/feed-grid";
import { markVideosAsNew, withNewBadges } from "@/subscription-feed/dom/new-badge/new-badge";
import { thumbnailUrlFromRichItem, videoIdFromRichItem } from "@/subscription-feed/dom/rich-item";
import { isAnimationsEnabled } from "@/subscription-feed/settings-state";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { composeNewContents, videoEntries, videoIdsIn, withoutUnsubscribedVideos } from "./mirror-band";
import { setContentsWithFlip } from "./mirror-flip";
import { awaitImagesReady, repaintInsertedThumbnails } from "./mirror-images";
import { alignOpenMenuToItsVideo } from "./mirror-open-menu";
import { pruneUnsubscribedShelfVideos } from "./mirror-shelf-prune";
import { mirrorSemiSubscribedShelfVideos } from "./mirror-shelf-semi-sub";

type MirrorFromApiParams = Prettify<{
  apiContents: Prettify<InnerTubeRichGridItem>[];
  hiddenVideoIds: Set<string>;
}>;

// The feed on screen stands in for the response, so a channel the user just left is gone before any
// request is made.
export async function dropUnsubscribedVideos() {
  const grid = readFeedGrid();
  if (!grid || grid.contents.length === 0) {
    return;
  }

  pruneUnsubscribedShelfVideos(grid.contents).catch(() => {});
  await writeGridContents({
    ...grid,
    composedContents: withoutUnsubscribedVideos(grid.contents)
  });
}

export async function mirrorFromApi({ apiContents, hiddenVideoIds }: MirrorFromApiParams) {
  const grid = readFeedGrid();
  if (!grid || grid.contents.length === 0) {
    return;
  }

  // Removal spans every band (Latest plus rich shelves); the inline reflow below only handles Latest,
  // so reconcile the shelves here. Runs before the unchanged-inline early return so a video that lives
  // only in a shelf is still pruned. Fire-and-forget: it awaits guide and oEmbed lookups, which must
  // not stall the synchronous inline reflow.
  mirrorSemiSubscribedShelfVideos({
    apiContents,
    hiddenVideoIds
  });
  pruneUnsubscribedShelfVideos(apiContents).catch(() => {});

  const listedContents = withoutUnsubscribedVideos(
    composeNewContents({
      apiContents,
      currentContents: grid.contents
    })
  );
  await writeGridContents({
    ...grid,
    // YouTube Semi-Subscribe hides these on purpose, so they skip the grace a briefly missing video gets.
    composedContents:
      hiddenVideoIds.size === 0
        ? listedContents
        : listedContents.filter(item => !hiddenVideoIds.has(videoIdFromRichItem(item) ?? ""))
  });
}

type WriteGridContentsParams = Prettify<{
  elGrid: PolymerElement;
  contents: Prettify<InnerTubeRichGridItem>[];
  composedContents: Prettify<InnerTubeRichGridItem>[];
}>;

async function writeGridContents({ elGrid, contents: currentContents, composedContents }: WriteGridContentsParams) {
  const previousInlineIds = videoIdsIn(currentContents);
  markVideosAsNew({
    contents: composedContents,
    previousInlineIds
  });

  const newContents = withNewBadges(composedContents);
  // A pass that only added or lapsed a badge leaves the band itself untouched, so it skips the entrance
  // animation, the removal ghosts and the thumbnail wait.
  const isBandUntouched =
    currentContents.length === composedContents.length &&
    currentContents.every((item, i) => item === composedContents[i]);
  if (isBandUntouched) {
    if (newContents !== currentContents) {
      elGrid.set("data.contents", newContents);
    }

    return;
  }

  const newEntries = videoEntries(composedContents).filter(({ videoId }) => !previousInlineIds.has(videoId));
  const newlyInsertedIds = new Set(newEntries.map(entry => entry.videoId));
  repaintInsertedThumbnails(newlyInsertedIds).catch(() => {});

  if (!isAnimationsEnabled()) {
    elGrid.set("data.contents", newContents);
    alignOpenMenuToItsVideo();
    return;
  }

  await awaitImagesReady(newEntries.map(({ item }) => thumbnailUrlFromRichItem(item)).filter(Boolean));
  await setContentsWithFlip({
    elGrid,
    newContents,
    newlyInsertedIds
  });
}
