import { isInViewport, nextFrame } from "@/subscription-feed/dom/animations";
import { createRemovalGhosts, dissolveRemovalGhosts } from "@/subscription-feed/dom/mirror/mirror-ghosts";
import { glideToRest, pinAtPosition, positionIn } from "@/subscription-feed/dom/mirror/mirror-glide";
import { isAnimationsEnabled } from "@/subscription-feed/settings-state";
import type { RelatedSectionData } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { videoIdFromLockup } from "@/subscription-feed/utils/video-id";
import { isLockupViewModel } from "@/subscription-feed/youtube-api/guards";
import { fetchVideoChannel } from "@/subscription-feed/youtube-api/oembed";

import {
  readRelatedTiles,
  RELATED_RESULTS_SELECTOR,
  relatedChips,
  relatedLockupElements,
  relatedSectionContents,
  relatedSections,
  videoIdFromRelatedLockup
} from "./related-list";

// The related list is drawn afresh on every request, so a tile missing from one poll has not gone
// anywhere - it was simply not drawn again. A tile only becomes a candidate after several polls in a row
// without it, and is only removed once oEmbed confirms the video no longer exists. A video confirmed to
// still exist is trusted for a while before it may be asked about again, and asks are capped per poll.
//
// A removed video stays removed for as long as this video's page is open. Switching chips re-renders
// the list - "All" restores it from a copy cached on the chip - so the video is also cut from every chip
// cache, and any re-render that still brings it back is pruned before it paints.
//
// The removal itself is a FLIP: the leaving tile is cloned into a ghost that dissolves in place, the
// model splices the item out (the section re-renders synchronously and keeps every surviving node), and
// the survivors, inverted back to where they stood in the same task, glide up into the gap.

const ABSENT_POLLS_BEFORE_PROBE = 3;
const AVAILABLE_TRUST_MS = 10 * 60 * 1000;
const MAX_PROBES_PER_POLL = 2;

interface RemovalTracking {
  absentPollsByVideoId: Map<string, number>;
  availableUntilByVideoId: Map<string, number>;
  deletedVideoIds: Set<string>;
  restoreObserver: MutationObserver | null;
}

function createTracking() {
  return {
    absentPollsByVideoId: new Map<string, number>(),
    availableUntilByVideoId: new Map<string, number>(),
    deletedVideoIds: new Set<string>(),
    restoreObserver: null
  };
}

// Replaced rather than cleared, so a probe still running for the previous video reports to its own copy.
let tracking: RemovalTracking = createTracking();

export function resetRelatedRemovalTracking() {
  tracking.restoreObserver?.disconnect();
  tracking = createTracking();
}

function collectProbeCandidates(freshVideoIds: Set<string>) {
  const { absentPollsByVideoId, availableUntilByVideoId } = tracking;
  const candidates: string[] = [];
  for (const videoId of readRelatedTiles().keys()) {
    if (freshVideoIds.has(videoId)) {
      absentPollsByVideoId.delete(videoId);
      continue;
    }

    const absentPolls = (absentPollsByVideoId.get(videoId) ?? 0) + 1;
    absentPollsByVideoId.set(videoId, absentPolls);
    const isProbeDue =
      absentPolls >= ABSENT_POLLS_BEFORE_PROBE && (availableUntilByVideoId.get(videoId) ?? 0) <= Date.now();
    if (isProbeDue) {
      candidates.push(videoId);
    }
  }
  return candidates.slice(0, MAX_PROBES_PER_POLL);
}

type FindDeletedRelatedParams = Prettify<{
  freshVideoIds: Set<string>;
  signal: AbortSignal;
}>;

// Asks about the tiles that stayed away for long enough; only requests, the page is left as it is.
export async function findDeletedRelated({ freshVideoIds, signal }: FindDeletedRelatedParams) {
  const { absentPollsByVideoId, availableUntilByVideoId } = tracking;
  const candidates = collectProbeCandidates(freshVideoIds);
  const verdicts = await Promise.all(
    candidates.map(async videoId => ({
      videoId,
      isAvailable: (
        await fetchVideoChannel({
          videoId,
          signal
        })
      ).isAvailable
    }))
  );
  // A request cut short reads as an available video, which nobody confirmed.
  if (signal.aborted) {
    return new Set<string>();
  }

  for (const { videoId, isAvailable } of verdicts) {
    absentPollsByVideoId.delete(videoId);

    if (isAvailable) {
      availableUntilByVideoId.set(videoId, Date.now() + AVAILABLE_TRUST_MS);
    }
  }
  return new Set(verdicts.filter(({ isAvailable }) => !isAvailable).map(({ videoId }) => videoId));
}

type SectionRemovalParams = Prettify<{
  elSection: PolymerElement;
  removedVideoIds: Set<string>;
}>;

type RemovedItemIndexesParams = Prettify<{
  contents: NonNullable<RelatedSectionData["contents"]>;
  removedVideoIds: Set<string>;
}>;

// Last first, so splicing one index never shifts the ones still to go.
function removedItemIndexes({ contents, removedVideoIds }: RemovedItemIndexesParams) {
  const indexes: number[] = [];
  for (const [iItem, { lockupViewModel }] of contents.entries()) {
    const videoId = isLockupViewModel(lockupViewModel) ? videoIdFromLockup(lockupViewModel) : null;
    if (videoId && removedVideoIds.has(videoId)) {
      indexes.unshift(iItem);
    }
  }
  return indexes;
}

function spliceRemovedItems({ elSection, removedVideoIds }: SectionRemovalParams) {
  for (const iItem of removedItemIndexes({
    contents: relatedSectionContents(elSection),
    removedVideoIds
  })) {
    elSection.splice("data.contents", iItem, 1);
  }
}

function cutFromChipCaches(removedVideoIds: Set<string>) {
  for (const elChip of relatedChips()) {
    const cachedContents = elChip.data.navigationEndpoint?.relatedChipCommand?.contents ?? [];
    for (const iItem of removedItemIndexes({
      contents: cachedContents,
      removedVideoIds
    })) {
      cachedContents.splice(iItem, 1);
    }
  }
}

function pruneRestoredDeletions() {
  for (const elSection of relatedSections()) {
    spliceRemovedItems({
      elSection,
      removedVideoIds: tracking.deletedVideoIds
    });
  }
}

function observeRestores() {
  const elResults = document.querySelector(RELATED_RESULTS_SELECTOR);
  if (tracking.restoreObserver || !elResults) {
    return;
  }

  tracking.restoreObserver = new MutationObserver(pruneRestoredDeletions);
  tracking.restoreObserver.observe(elResults, {
    childList: true,
    subtree: true
  });
}

async function removeFromSection({ elSection, removedVideoIds }: SectionRemovalParams) {
  const elLockups = relatedLockupElements(elSection);
  const elRemoved = elLockups.filter(elLockup => removedVideoIds.has(videoIdFromRelatedLockup(elLockup) ?? ""));
  // A hidden tab draws no frames, so waiting for one would hold up every later write.
  const isAnimated = isAnimationsEnabled() && !document.hidden && elRemoved.some(elLockup => isInViewport(elLockup));
  if (!isAnimated) {
    spliceRemovedItems({
      elSection,
      removedVideoIds
    });
    return;
  }

  const survivors = elLockups
    .filter(elLockup => !elRemoved.includes(elLockup))
    .map(elItem => ({
      elItem,
      before: positionIn({ elItem })
    }));
  const ghosts = createRemovalGhosts(elRemoved);
  spliceRemovedItems({
    elSection,
    removedVideoIds
  });
  const gliders = survivors.filter(survivor => pinAtPosition(survivor));
  await nextFrame();
  for (const { elItem } of gliders) {
    glideToRest(elItem);
  }
  dissolveRemovalGhosts(ghosts);
}

export async function removeDeletedRelated(removedVideoIds: Set<string>) {
  pruneRestoredDeletions();

  if (removedVideoIds.size === 0) {
    return;
  }

  for (const videoId of removedVideoIds) {
    tracking.deletedVideoIds.add(videoId);
  }
  // A list restored from a chip cache is that very array, so the live section goes first, through
  // Polymer: cutting the cache first would drop the item under the renderer and leave its tile painted.
  // Every section is spliced by the time the calls return, and only the glide is waited for, so a chip
  // picked meanwhile already finds a clean cache.
  const removals = relatedSections().map(elSection =>
    removeFromSection({
      elSection,
      removedVideoIds
    })
  );
  cutFromChipCaches(removedVideoIds);
  observeRestores();
  await Promise.all(removals);
}
