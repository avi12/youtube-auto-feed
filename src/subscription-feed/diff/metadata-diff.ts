import { readGenericDomSnapshot } from "@/subscription-feed/dom/query/query";
import { batchUpdateVideosInDom } from "@/subscription-feed/dom/update";
import { reconcileShortsMetadata } from "@/subscription-feed/dom/update/shorts-reconcile";
import type { SnapshotPair, VideoSnapshot } from "@/subscription-feed/types/video";
import { isThumbnailUrlChanged } from "@/subscription-feed/utils/thumbnail-change";

import { withHeldThumbnail } from "./held-thumbnail";

const COMPARED_FIELDS = [
  "title",
  "status",
  "viewCountText",
  "publishedTimeText",
  "isChannelLive",
  "watchProgressPercent"
] as const;

function isMetadataPartsChanged({ previous, fresh }: SnapshotPair) {
  return (
    previous.metadataParts.length !== fresh.metadataParts.length ||
    fresh.metadataParts.some(({ text, accessibilityLabel }, i) => {
      const previousPart = previous.metadataParts[i];
      return previousPart?.text !== text || previousPart.accessibilityLabel !== accessibilityLabel;
    })
  );
}

export function hasMetadataChange(pair: SnapshotPair) {
  const { previous, fresh } = pair;
  return (
    COMPARED_FIELDS.some(field => previous[field] !== fresh[field]) ||
    isThumbnailUrlChanged(pair) ||
    isMetadataPartsChanged(pair)
  );
}

interface StickyWatchProgressParams {
  fresh: VideoSnapshot;
  previous: VideoSnapshot | undefined;
}

// YouTube inconsistently drops the watch-progress overlay; carry the last value
// forward so the tile isn't rebuilt and flickered.
export function withStickyWatchProgress({ fresh, previous }: StickyWatchProgressParams) {
  return {
    ...fresh,
    watchProgressPercent: fresh.watchProgressPercent ?? previous?.watchProgressPercent ?? null
  };
}

interface SnapshotComparison {
  previousSnapshot: Map<string, VideoSnapshot>;
  freshSnapshots: VideoSnapshot[];
}

function patchChangedVideos({ previousSnapshot, freshSnapshots }: SnapshotComparison) {
  const changes = freshSnapshots.flatMap(fresh => {
    const previous = previousSnapshot.get(fresh.videoId);
    const pair = previous && {
      previous,
      fresh
    };
    return pair && hasMetadataChange(pair) ? pair : [];
  });
  return {
    changes,
    appliedVideoIds: changes.length > 0 ? batchUpdateVideosInDom(changes) : new Set<string>()
  };
}

function withHeldThumbnails({ previousSnapshot, freshSnapshots }: SnapshotComparison) {
  return freshSnapshots.map(fresh => {
    const previous = previousSnapshot.get(fresh.videoId);
    return previous
      ? withHeldThumbnail({
          previous,
          fresh
        })
      : fresh;
  });
}

// Returns what every video of the response shows now, to compare the next response with.
export function detectAndApplyMetadataChanges({ previousSnapshot, freshSnapshots }: SnapshotComparison) {
  const shownSnapshots = withHeldThumbnails({
    previousSnapshot,
    freshSnapshots
  }).map(fresh =>
    withStickyWatchProgress({
      fresh,
      previous: previousSnapshot.get(fresh.videoId)
    })
  );
  reconcileShortsMetadata(shownSnapshots);
  const { changes, appliedVideoIds } = patchChangedVideos({
    previousSnapshot,
    freshSnapshots: shownSnapshots
  });

  // A deferred (off-viewport) update can be stranded when the grid reflows and rebinds videos to
  // other tile elements before it applies. Keeping the previous snapshot for those ids re-detects
  // the change on the next poll and re-schedules against the elements the video currently occupies.
  const snapshots = new Map(shownSnapshots.map(shown => [shown.videoId, shown]));
  for (const { previous } of changes) {
    if (!appliedVideoIds.has(previous.videoId)) {
      snapshots.set(previous.videoId, previous);
    }
  }
  return snapshots;
}

// Page-agnostic metadata pass for non-subscription pages (channel grid + trailer, search, home).
// Stateless: the "previous" is read straight off the live tiles, so each poll just reconciles
// whatever the page currently shows toward the freshly fetched data, with no baseline to seed.
export function applyGenericMetadataUpdates(freshSnapshots: VideoSnapshot[]) {
  const previousSnapshot = readGenericDomSnapshot();
  const shownSnapshots = withHeldThumbnails({
    previousSnapshot,
    freshSnapshots
  });
  reconcileShortsMetadata(shownSnapshots);
  patchChangedVideos({
    previousSnapshot,
    freshSnapshots: shownSnapshots
  });
}
