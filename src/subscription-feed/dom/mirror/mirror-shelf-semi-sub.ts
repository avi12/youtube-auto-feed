import { finishAll } from "@/subscription-feed/dom/animations";
import { findRichItemIndex, isSemiSubscribedRichItem, videoIdFromRichItem } from "@/subscription-feed/dom/rich-item";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { textFromInnerTubeText } from "@/subscription-feed/youtube-api/renderer-fields";

import { videoEntries, videoIdsIn } from "./mirror-band";
import { writeShelf } from "./mirror-shelf-write";
import { usableShelves } from "./mirror-tiles";

// YouTube Semi-Subscribe lists videos from channels the viewer is not subscribed to, and owns whether
// they stay listed. The shelf mirror never adds to a shelf and never trusts absence, so its tagged videos
// are mirrored here: one joins a shelf when the response lists it there, right after its nearest listed
// neighbour, and leaves once that same shelf in the response stops listing it. It also hides videos of
// subscribed channels, naming them in the response, and those leave every shelf at once. Shelves pair up
// by title and occurrence, since YouTube may emit a title more than once.

type RichGridItem = Prettify<InnerTubeRichGridItem>;

type InsertionIndexParams = Prettify<{
  contents: RichGridItem[];
  precedingItems: RichGridItem[];
}>;

function insertionIndex({ contents, precedingItems }: InsertionIndexParams) {
  for (const { videoId } of videoEntries(precedingItems).reverse()) {
    const iNeighbour = findRichItemIndex({
      contents,
      videoId
    });
    if (iNeighbour !== -1) {
      return iNeighbour + 1;
    }
  }
  return 0;
}

// A shelf the response left out says nothing about the tagged videos in it, but a hidden video goes
// wherever it is.
type MergeShelfParams = Prettify<{
  currentContents: RichGridItem[];
  apiContents: RichGridItem[];
  hiddenVideoIds: Set<string>;
}>;

function mergeSemiSubscribedVideos({ currentContents, apiContents, hiddenVideoIds }: MergeShelfParams) {
  const apiVideoIds = videoIdsIn(apiContents);
  const isShelfInResponse = apiContents.length > 0;
  let contents = currentContents.filter(item => {
    const videoId = videoIdFromRichItem(item) ?? "";
    const isDropped = isShelfInResponse && isSemiSubscribedRichItem(item) && !apiVideoIds.has(videoId);
    return !isDropped && !hiddenVideoIds.has(videoId);
  });
  for (const [iApiItem, apiItem] of apiContents.entries()) {
    const videoId = videoIdFromRichItem(apiItem);
    const isJoining =
      !!videoId &&
      isSemiSubscribedRichItem(apiItem) &&
      !hiddenVideoIds.has(videoId) &&
      !videoIdsIn(contents).has(videoId);
    if (isJoining) {
      const iInsertion = insertionIndex({
        contents,
        precedingItems: apiContents.slice(0, iApiItem)
      });
      contents = contents.toSpliced(iInsertion, 0, apiItem);
    }
  }
  return contents;
}

type MirrorSemiSubscribedShelfVideosParams = Prettify<{
  apiContents: RichGridItem[];
  hiddenVideoIds: Set<string>;
  signal: AbortSignal;
}>;

export async function mirrorSemiSubscribedShelfVideos({
  apiContents,
  hiddenVideoIds,
  signal
}: MirrorSemiSubscribedShelfVideosParams) {
  const unpairedApiShelves = apiContents.flatMap(item => item.richSectionRenderer?.content?.richShelfRenderer ?? []);
  const shelfWrites = usableShelves().map(({ elShelf, title, contents: currentContents }) => {
    const iApiShelf = unpairedApiShelves.findIndex(apiShelf => textFromInnerTubeText(apiShelf.title) === title);
    const [apiShelf] = iApiShelf === -1 ? [] : unpairedApiShelves.splice(iApiShelf, 1);
    return writeShelf({
      elShelf,
      currentContents,
      contents: mergeSemiSubscribedVideos({
        currentContents,
        apiContents: apiShelf?.contents ?? [],
        hiddenVideoIds
      }),
      signal
    });
  });
  await finishAll(shelfWrites);
}
