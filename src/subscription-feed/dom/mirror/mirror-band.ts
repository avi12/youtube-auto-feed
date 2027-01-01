import {
  channelIdsFromRichItem,
  isCollaborativeRichItem,
  isSemiSubscribedRichItem,
  videoIdFromRichItem
} from "@/subscription-feed/dom/rich-item";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import {
  isAnyChannelLeft,
  isEveryChannelLeft,
  isLeftChannel
} from "@/subscription-feed/youtube-api/subscribed-channels";

import { absenceCountByVideoId, BOUNDARY_TAIL_SIZE, STICKY_DELETE_POLLS } from "./mirror-constants";

type RichGridItem = Prettify<InnerTubeRichGridItem>;

type BandEntry = Prettify<{
  videoId: string;
  item: RichGridItem;
}>;

export function videoEntries(contents: RichGridItem[]) {
  const entries: BandEntry[] = [];
  for (const item of contents) {
    const videoId = videoIdFromRichItem(item);
    if (videoId) {
      entries.push({
        videoId,
        item
      });
    }
  }
  return entries;
}

export function videoIdsIn(contents: RichGridItem[]) {
  return new Set(videoEntries(contents).map(entry => entry.videoId));
}

type IsSameContentsParams = Prettify<{
  contents: RichGridItem[];
  otherContents: RichGridItem[];
}>;

// Item by item: YouTube appends videos to the very array it already holds, so the array itself tells nothing.
export function isSameContents({ contents, otherContents }: IsSameContentsParams) {
  return contents.length === otherContents.length && contents.every((item, i) => item === otherContents[i]);
}

// The user just left one of the video's channels, which makes its absence from a response a real removal.
function isFromLeftChannel(item: RichGridItem) {
  return isAnyChannelLeft() && channelIdsFromRichItem(item).some(isLeftChannel);
}

// Known from the unsubscribe itself, so these videos go without waiting for a response to drop them, and
// stay gone while YouTube still lists them. A collaboration stays for a collaborator still followed.
export function withoutUnsubscribedVideos(contents: RichGridItem[]) {
  if (!isAnyChannelLeft()) {
    return contents;
  }

  return contents.filter(item => isSemiSubscribedRichItem(item) || !isEveryChannelLeft(channelIdsFromRichItem(item)));
}

type BandsParams = Prettify<{
  currentBand: BandEntry[];
  apiBand: BandEntry[];
}>;

function countAbsencesAndRetain({ currentBand, apiBand }: BandsParams) {
  const currentBandIds = new Set(currentBand.map(entry => entry.videoId));
  const apiBandIds = new Set(apiBand.map(entry => entry.videoId));
  const iTailStart = currentBand.length - BOUNDARY_TAIL_SIZE;
  const paginationNoiseIds = new Set(
    currentBand
      .filter(({ item }, i) => (i >= iTailStart || isCollaborativeRichItem(item)) && !isFromLeftChannel(item))
      .map(entry => entry.videoId)
  );
  for (const videoId of absenceCountByVideoId.keys()) {
    const isStillAbsent = currentBandIds.has(videoId) && !apiBandIds.has(videoId);
    if (!isStillAbsent) {
      absenceCountByVideoId.delete(videoId);
    }
  }

  const retainedIds = new Set<string>();
  for (const videoId of currentBandIds) {
    if (apiBandIds.has(videoId)) {
      continue;
    }

    const absenceCount = (absenceCountByVideoId.get(videoId) ?? 0) + 1;
    absenceCountByVideoId.set(videoId, absenceCount);

    const isRetained = paginationNoiseIds.has(videoId) && absenceCount <= STICKY_DELETE_POLLS;
    if (isRetained) {
      retainedIds.add(videoId);
    }
  }
  return retainedIds;
}

// The videos both bands list in the same order: their longest common subsequence.
function sharedAnchorIds({ currentBand, apiBand }: BandsParams) {
  const suffixLengths: number[][] = Array.from({ length: currentBand.length + 1 }, () => []);
  function suffixRowAt(iCurrent: number) {
    return suffixLengths[iCurrent] ?? [];
  }

  for (let iCurrent = currentBand.length - 1; iCurrent >= 0; iCurrent--) {
    const suffixRow = suffixRowAt(iCurrent);
    const nextRow = suffixRowAt(iCurrent + 1);
    for (let iApi = apiBand.length - 1; iApi >= 0; iApi--) {
      suffixRow[iApi] =
        currentBand[iCurrent]?.videoId === apiBand[iApi]?.videoId
          ? (nextRow[iApi + 1] ?? 0) + 1
          : Math.max(nextRow[iApi] ?? 0, suffixRow[iApi + 1] ?? 0);
    }
  }

  const anchorIds: string[] = [];
  let iCurrent = 0;
  let iApi = 0;
  while (iCurrent < currentBand.length && iApi < apiBand.length) {
    const videoId = currentBand[iCurrent]?.videoId;
    if (videoId && videoId === apiBand[iApi]?.videoId) {
      anchorIds.push(videoId);
      iCurrent++;
      iApi++;
    } else if ((suffixRowAt(iCurrent + 1)[iApi] ?? 0) >= (suffixRowAt(iCurrent)[iApi + 1] ?? 0)) {
      iCurrent++;
    } else {
      iApi++;
    }
  }
  return anchorIds;
}

type SplitAtAnchorsParams = Prettify<{
  band: BandEntry[];
  anchorIds: string[];
}>;

function splitAtAnchors({ band, anchorIds }: SplitAtAnchorsParams) {
  const segments: BandEntry[][] = [[]];
  for (const entry of band) {
    if (entry.videoId === anchorIds[segments.length - 1]) {
      segments.push([]);
    } else {
      segments.at(-1)?.push(entry);
    }
  }
  return segments;
}

// The shared anchors split both bands into aligned segments. Each merged segment keeps the current
// band's dropped-but-retained items, then the api band's items (reusing the live DOM item when present),
// then the anchor itself.
function mergeBand({ currentBand, apiBand }: BandsParams) {
  const retainedIds = countAbsencesAndRetain({
    currentBand,
    apiBand
  });
  const anchorIds = sharedAnchorIds({
    currentBand,
    apiBand
  });
  const apiSegments = splitAtAnchors({
    band: apiBand,
    anchorIds
  });
  const currentItemById = new Map(currentBand.map(({ videoId, item }) => [videoId, item]));
  return splitAtAnchors({
    band: currentBand,
    anchorIds
  }).flatMap((currentSegment, iSegment) => {
    const anchorItem = currentItemById.get(anchorIds[iSegment] ?? "");
    return [
      ...currentSegment.filter(({ videoId }) => retainedIds.has(videoId)).map(entry => entry.item),
      ...(apiSegments[iSegment] ?? []).map(({ videoId, item }) => currentItemById.get(videoId) ?? item),
      ...(anchorItem ? [anchorItem] : [])
    ];
  });
}

type ReflowBandParams = Prettify<{
  currentContents: RichGridItem[];
  targetBand: RichGridItem[];
}>;

// Each slot between the section markers takes the next band item; the last slot takes all that are left.
function reflowBandIntoSlots({ currentContents, targetBand }: ReflowBandParams) {
  const iLastSlot = currentContents.findLastIndex(item => !!videoIdFromRichItem(item));
  const originalIndexByItem = new Map([...currentContents.entries()].map(([i, item]) => [item, i]));
  const pendingItems = [...targetBand];
  const result: RichGridItem[] = [];
  for (const [iItem, slotItem] of currentContents.entries()) {
    if (!videoIdFromRichItem(slotItem)) {
      result.push(slotItem);
      continue;
    }

    for (const item of pendingItems.splice(0, iItem === iLastSlot ? pendingItems.length : 1)) {
      const iOriginal = originalIndexByItem.get(item);
      const isIndexMoved = iOriginal !== undefined && iOriginal !== result.length;
      result.push(isIndexMoved ? structuredClone(item) : item);
    }
  }
  return result;
}

type ComposeNewContentsParams = Prettify<{
  apiContents: RichGridItem[];
  currentContents: RichGridItem[];
}>;

export function composeNewContents({ apiContents, currentContents }: ComposeNewContentsParams) {
  const currentBand = videoEntries(currentContents);
  if (currentBand.length === 0) {
    return currentContents;
  }

  const targetBand = mergeBand({
    currentBand,
    apiBand: videoEntries(apiContents)
  });
  const isUnchanged =
    targetBand.length === currentBand.length &&
    targetBand.every((item, i) => videoIdFromRichItem(item) === currentBand[i]?.videoId);
  return isUnchanged
    ? currentContents
    : reflowBandIntoSlots({
        currentContents,
        targetBand
      });
}
