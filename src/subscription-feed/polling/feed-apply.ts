import { detectAndApplyMetadataChanges, withStickyWatchProgress } from "@/subscription-feed/diff/metadata-diff";
import { cleanOrphanedGridItems } from "@/subscription-feed/dom/cleanup/orphan-cleanup";
import { mirrorFromApi } from "@/subscription-feed/dom/mirror/mirror";
import { PageWrite, pageWrites } from "@/subscription-feed/page-writes";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { isOnSubscriptionsPage } from "@/subscription-feed/utils/subscriptions-page";
import { fetchInitialVideos } from "@/subscription-feed/youtube-api/fetch";
import { browseResultFrom } from "@/subscription-feed/youtube-api/parse-response";

import {
  announcedFeed,
  type FeedAnswer,
  type FeedPayload,
  type FeedSession,
  feedSession,
  isFeedLive,
  takeTicket
} from "./feed-session";
import { isVisitOver } from "./visit";

interface FeedWriteParams {
  session: FeedSession;
  signal: AbortSignal;
}

function preloadSnapshotThumbnails(snapshots: VideoSnapshot[]) {
  for (const { thumbnailUrl } of snapshots) {
    if (thumbnailUrl) {
      new Image().src = thumbnailUrl;
    }
  }
}

function patchMetadata({ session, snapshots }: { session: FeedSession; snapshots: VideoSnapshot[] }) {
  const previousSnapshots = session.snapshots;
  const { deferredVideoIds } = detectAndApplyMetadataChanges({
    previousSnapshot: previousSnapshots,
    freshSnapshots: snapshots
  });
  session.snapshots = new Map(
    snapshots.map(fresh => {
      const previous = previousSnapshots.get(fresh.videoId);
      const isDeferred = !!previous && deferredVideoIds.has(fresh.videoId);
      return [
        fresh.videoId,
        isDeferred
          ? previous
          : withStickyWatchProgress({
              fresh,
              previous
            })
      ];
    })
  );
}

type WritePayloadParams = FeedWriteParams & { payload: FeedPayload };

async function writePayload({ session, payload, signal }: WritePayloadParams) {
  // Runs before the mirror so metadata changes on a structural poll patch the DOM instead of being absorbed.
  patchMetadata({
    session,
    snapshots: payload.snapshots
  });
  await mirrorFromApi({
    apiContents: payload.apiContents,
    hiddenVideoIds: payload.hiddenVideoIds,
    signal
  });

  if (!signal.aborted) {
    cleanOrphanedGridItems();
  }
}

export async function applyFeedAnswer({ session, payload, ticket, signal }: FeedWriteParams & FeedAnswer) {
  if (ticket < session.newestTicket) {
    return;
  }

  session.newestTicket = ticket;
  preloadSnapshotThumbnails(payload.snapshots);
  await pageWrites.enqueue({
    key: PageWrite.Feed,
    signal,
    run: () =>
      writePayload({
        session,
        payload,
        signal
      })
  });
}

export async function refreshFeed({ session, signal }: FeedWriteParams) {
  const ticket = takeTicket();
  const payload = await fetchInitialVideos({ signal });
  const isAnswerUsable = !!payload && !signal.aborted && !isVisitOver();
  if (isAnswerUsable) {
    await applyFeedAnswer({
      session,
      payload,
      ticket,
      signal
    });
  }
}

// A response heard while the feed is rendered but hidden or switched off is skipped: the feed is asked
// again the moment it is live.
export function handleBrowseResponse(response: unknown) {
  const session = feedSession.get();
  const isFeedPaused = !!session?.isReady.get() && !isFeedLive(session);
  const isResponseWanted = isOnSubscriptionsPage() && !isFeedPaused;
  const payload = isResponseWanted ? browseResultFrom(response) : null;
  if (!payload) {
    return;
  }

  preloadSnapshotThumbnails(payload.snapshots);
  announcedFeed.set({
    payload,
    ticket: takeTicket(),
    receivedAt: Date.now()
  });
}
