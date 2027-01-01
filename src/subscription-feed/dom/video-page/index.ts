import { PageWrite, pageWrites } from "@/subscription-feed/page-writes";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { isOnShortsPage, videoIdFromLocation } from "@/subscription-feed/utils/subscriptions-page";
import type { EndScreenVideo } from "@/subscription-feed/youtube-api/parse-watch-next";
import { textFromInnerTubeText } from "@/subscription-feed/youtube-api/renderer-fields";
import { fetchWatchNext, type WatchNextSnapshot } from "@/subscription-feed/youtube-api/watch-next";

import { applyShortsTitle, applySubscriberCount, applyWatchTitle, refreshNativeVideoMetadata } from "./current-video";
import { applyEndScreenUpdates, refreshEndScreenPictures, resetEndScreenTracking } from "./end-screen";
import {
  isPlayerInMode,
  PlayerMode,
  refreshUnstartedPlayerThumbnail,
  releaseReplacedPictures
} from "./player-pictures";
import { applyRelatedUpdates, relatedLockupElements, relatedSections, selectedRelatedChipToken } from "./related-list";
import { findDeletedRelated, removeDeletedRelated, resetRelatedRemovalTracking } from "./related-removal";

// One refresh of a video page. A watch page re-reads its header, related list and end screen from /next;
// a Short only has its overlay title to keep current. Pictures are byte-checked on their own, slower
// cadence, since each check downloads the image again.
//
// Everything is asked for first and then applied in one queued write, which reads the page as it is by
// then. Crossfades finish outside of it: a slow picture must not hold up other writes.

export function resetVideoPageTracking() {
  resetRelatedRemovalTracking();
  resetEndScreenTracking();
  releaseReplacedPictures();
}

type RefreshVideoPageParams = Prettify<{
  videoId: string;
  isPictureCheckDue: boolean;
  signal: AbortSignal;
}>;

type PageVisit = Prettify<Pick<RefreshVideoPageParams, "videoId" | "signal">>;

function isStillShowing({ videoId, signal }: PageVisit) {
  return !signal.aborted && videoIdFromLocation() === videoId;
}

// The end screen is a draw of suggestions like the related list, worded the same short way, so a tile
// this draw of the end screen left out is still refreshed when the related list has its video.
function endScreenCandidates({ related, endScreenVideos }: WatchNextSnapshot) {
  return new Map<string, Prettify<EndScreenVideo>>([
    ...related.map(fresh => [fresh.videoId, fresh] as const),
    ...endScreenVideos
  ]);
}

type IsUsableAnswerParams = Prettify<PageVisit & { watchNext: WatchNextSnapshot }>;

// The answer is dropped when the viewer moved on to another video while it was in flight.
function isUsableAnswer({ watchNext, videoId, signal }: IsUsableAnswerParams) {
  return (
    (watchNext.videoId === "" || watchNext.videoId === videoId) &&
    isStillShowing({
      videoId,
      signal
    })
  );
}

function applyHeader({ title, subscriberCountText }: WatchNextSnapshot) {
  if (title) {
    applyWatchTitle(title);
  }

  if (subscriberCountText) {
    applySubscriberCount(subscriberCountText);
  }
}

type ApplySuggestionsParams = Prettify<{
  watchNext: WatchNextSnapshot;
  signal: AbortSignal;
}>;

function applySuggestions({ watchNext, signal }: ApplySuggestionsParams) {
  const relatedCrossfades = applyRelatedUpdates(watchNext.related);
  const endScreenCrossfades = isPlayerInMode(PlayerMode.Ended)
    ? applyEndScreenUpdates({
        freshVideos: endScreenCandidates(watchNext),
        signal
      })
    : [];
  return [...relatedCrossfades, ...endScreenCrossfades];
}

async function refreshShortsPage(visit: PageVisit) {
  const { videoId, signal } = visit;
  const watchNext = await fetchWatchNext({
    videoId,
    selectedChipToken: null,
    displayedRelatedCount: 0,
    signal
  });
  if (!watchNext) {
    return;
  }

  await pageWrites.enqueue({
    key: PageWrite.VideoPage,
    signal,
    run() {
      const isUsable = isUsableAnswer({
        ...visit,
        watchNext
      });
      if (isUsable) {
        applyShortsTitle({
          videoId,
          title: textFromInnerTubeText(watchNext.title)
        });
      }
    }
  });
}

async function refreshWatchPage({ isPictureCheckDue, ...visit }: RefreshVideoPageParams) {
  const { videoId, signal } = visit;
  releaseReplacedPictures();
  refreshNativeVideoMetadata(videoId);
  const selectedChipToken = selectedRelatedChipToken();
  const watchNext = await fetchWatchNext({
    videoId,
    selectedChipToken,
    displayedRelatedCount: relatedSections().flatMap(relatedLockupElements).length,
    signal
  });
  const isUsable =
    watchNext !== null &&
    isUsableAnswer({
      ...visit,
      watchNext
    });
  if (!isUsable) {
    return;
  }

  // A chip picked in the meantime shows another list, whose videos this answer says nothing about.
  const isSameListShown = selectedRelatedChipToken() === selectedChipToken;
  const deletedVideoIds = isSameListShown
    ? await findDeletedRelated({
        freshVideoIds: new Set(watchNext.related.map(fresh => fresh.videoId)),
        signal
      })
    : new Set<string>();

  let crossfades: Promise<unknown> = Promise.resolve();
  await pageWrites.enqueue({
    key: PageWrite.VideoPage,
    signal,
    async run() {
      if (!isStillShowing(visit)) {
        return;
      }

      applyHeader(watchNext);
      crossfades = Promise.allSettled(
        applySuggestions({
          watchNext,
          signal
        })
      );
      await removeDeletedRelated(deletedVideoIds);
    }
  });
  // The byte checks ask what each picture shows, so the crossfades have to land first.
  await crossfades;

  if (!isStillShowing(visit)) {
    return;
  }

  await Promise.all([
    isPictureCheckDue ? refreshUnstartedPlayerThumbnail(signal) : null,
    isPlayerInMode(PlayerMode.Ended)
      ? refreshEndScreenPictures({
          isRecheckDue: isPictureCheckDue,
          signal
        })
      : null
  ]);
}

export async function refreshVideoPage(refresh: RefreshVideoPageParams) {
  await (isOnShortsPage() ? refreshShortsPage(refresh) : refreshWatchPage(refresh));
}
