import type { SubscriptionChange } from "@/shared/messaging";
import { createCell, createEffect } from "@/shared/reactivity/cell";
import { startPoller } from "@/shared/reactivity/poller";
import { cleanOrphanedGridItems } from "@/subscription-feed/dom/cleanup/orphan-cleanup";
import { dropUnsubscribedVideos } from "@/subscription-feed/dom/mirror/mirror";
import { readDomSnapshot } from "@/subscription-feed/dom/query/query";
import { RICH_SHELF_SELECTOR } from "@/subscription-feed/dom/selectors";
import { PageWrite, pageWrites } from "@/subscription-feed/page-writes";
import { isDomContentReady } from "@/subscription-feed/readiness";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import { isRichShelfData } from "@/subscription-feed/youtube-api/guards";
import { recordSubscriptionChange } from "@/subscription-feed/youtube-api/subscribed-channels";

import { INITIAL_POLL_DELAY_MS, ORPHAN_CLEANUP_INTERVAL_MS, POLL_INTERVAL_MS } from "./cadence";
import { applyFeedAnswer, refreshFeed } from "./feed-apply";
import { announcedFeed, type FeedSession, feedSession, isFeedLive, pendingSubscriptionChange } from "./feed-session";
import { trackPageReadiness } from "./page-readiness";
import { startThumbnailWatch } from "./thumbnail-watch";
import type { Visit } from "./visit";

const ANNOUNCED_FEED_STALE_MS = 5 * 1000;

/** Lets the dev bridge hold the timers while a scenario drives the feed by hand */
export const isPollingPaused = createCell(false);

function waitForPolymerToFinishRendering() {
  return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

async function readBaseline(session: FeedSession) {
  // Polymer may still be rendering a collapsed shelf when the grid is ready, so each one gets time to settle
  for (const elShelf of document.querySelectorAll<PolymerElement>(RICH_SHELF_SELECTOR)) {
    const isCollapsedShelf = isRichShelfData(elShelf.data) && elShelf.data.isExpanded === false;
    if (isCollapsedShelf) {
      await waitForPolymerToFinishRendering();
    }
  }
  session.snapshots = readDomSnapshot();
  session.readyAt = Date.now();
}

function createFeedSession(signal: AbortSignal) {
  const session: FeedSession = {
    signal,
    isReady: trackPageReadiness({
      isReady: isDomContentReady,
      signal,
      prepare: () =>
        pageWrites.enqueue({
          key: PageWrite.Baseline,
          signal,
          run: () => readBaseline(session)
        })
    }),
    readyAt: 0,
    snapshots: new Map(),
    newestTicket: 0
  };
  return session;
}

interface LiveFeedParams {
  session: FeedSession;
  signal: AbortSignal;
}

function startFeedPolling({ session, signal }: LiveFeedParams) {
  startThumbnailWatch(signal);
  startPoller({
    intervalMs: ORPHAN_CLEANUP_INTERVAL_MS,
    firstDelayMs: ORPHAN_CLEANUP_INTERVAL_MS,
    signal,
    async run() {
      await new Promise(resolve => requestIdleCallback(resolve));
      await pageWrites.enqueue({
        key: PageWrite.OrphanCleanup,
        signal,
        run: cleanOrphanedGridItems
      });
    }
  });
  return startPoller({
    intervalMs: POLL_INTERVAL_MS,
    firstDelayMs: Math.max(0, session.readyAt + INITIAL_POLL_DELAY_MS - Date.now()),
    signal,
    async run() {
      if (!isPollingPaused.get()) {
        await refreshFeed({
          session,
          signal
        });
      }
    }
  });
}

interface ShowSubscriptionChangeParams {
  change: SubscriptionChange;
  refresh: () => void;
  signal: AbortSignal;
}

// The left channel's videos go at once from what is already known; the refresh then brings the feed YouTube
// now serves. A change cut short stays pending, so it shows once the feed is live again.
async function showSubscriptionChange({ change, refresh, signal }: ShowSubscriptionChangeParams) {
  const isShown = await pageWrites.enqueue({
    key: PageWrite.LeftChannels,
    signal,
    async run() {
      await dropUnsubscribedVideos({ signal });

      if (!signal.aborted) {
        cleanOrphanedGridItems();
      }
    }
  });
  const isStillPending = isShown && !signal.aborted && pendingSubscriptionChange.get() === change;
  if (isStillPending) {
    pendingSubscriptionChange.set(null);
    refresh();
  }
}

function runLiveFeed({ session, signal }: LiveFeedParams) {
  const poller = startFeedPolling({
    session,
    signal
  });

  createEffect({
    select: pendingSubscriptionChange.get,
    signal,
    run({ value: change, signal: changeSignal }) {
      if (change) {
        showSubscriptionChange({
          change,
          refresh: () => poller.runNow(),
          signal: changeSignal
        }).catch(() => {});
      }
    }
  });

  createEffect({
    select: announcedFeed.get,
    signal,
    run({ value: announced }) {
      if (!announced) {
        return;
      }

      announcedFeed.set(null);
      applyFeedAnswer({
        ...announced,
        session,
        signal
      }).catch(() => {});
    }
  });
}

function forgetStaleAnnouncement() {
  const announced = announcedFeed.get();
  const isStale = !!announced && Date.now() - announced.receivedAt >= ANNOUNCED_FEED_STALE_MS;
  if (isStale) {
    announcedFeed.set(null);
  }
}

export function startFeedMonitor({ signal }: { visit: Visit; signal: AbortSignal }) {
  forgetStaleAnnouncement();
  const session = createFeedSession(signal);
  feedSession.set(session);
  signal.addEventListener("abort", () => feedSession.set(null), { once: true });

  createEffect({
    select: () => isFeedLive(session),
    signal,
    run({ value: isLive, signal: liveSignal }) {
      if (isLive) {
        runLiveFeed({
          session,
          signal: liveSignal
        });
      }
    }
  });
}

export function handleSubscriptionChange(change: SubscriptionChange) {
  recordSubscriptionChange(change);
  pendingSubscriptionChange.set(change);
}
