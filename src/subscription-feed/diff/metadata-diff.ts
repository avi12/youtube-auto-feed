import { readGenericDomSnapshot } from "@/subscription-feed/dom/query/query";
import { batchUpdateVideosInDom } from "@/subscription-feed/dom/update";
import { reconcileShortsMetadata } from "@/subscription-feed/dom/update/shorts-reconcile";
import type { SnapshotPair, VideoSnapshot } from "@/subscription-feed/types/video";
import { isThumbnailUrlChanged } from "@/subscription-feed/utils/thumbnail-change";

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

export function detectAndApplyMetadataChanges({ previousSnapshot, freshSnapshots }: SnapshotComparison) {
  reconcileShortsMetadata(freshSnapshots);
  const { changes, appliedVideoIds } = patchChangedVideos({
    previousSnapshot,
    freshSnapshots: freshSnapshots.map(fresh =>
      withStickyWatchProgress({
        fresh,
        previous: previousSnapshot.get(fresh.videoId)
      })
    )
  });

  // A deferred (off-viewport) update can be stranded when the grid reflows and rebinds videos to
  // other tile elements before it applies. Keeping the previous snapshot for those ids re-detects
  // the change on the next poll and re-schedules against the elements the video currently occupies.
  const snapshot = new Map(previousSnapshot);
  const deferredVideoIds = new Set<string>();
  for (const { fresh } of changes) {
    if (appliedVideoIds.has(fresh.videoId)) {
      snapshot.set(fresh.videoId, fresh);
    } else {
      deferredVideoIds.add(fresh.videoId);
    }
  }
  return {
    snapshot,
    deferredVideoIds
  };
}

// Page-agnostic metadata pass for non-subscription pages (channel grid + trailer, search, home).
// Stateless: the "previous" is read straight off the live tiles, so each poll just reconciles
// whatever the page currently shows toward the freshly fetched data, with no baseline to seed.
export function applyGenericMetadataUpdates(freshSnapshots: VideoSnapshot[]) {
  reconcileShortsMetadata(freshSnapshots);
  patchChangedVideos({
    previousSnapshot: readGenericDomSnapshot(),
    freshSnapshots
  });
}
