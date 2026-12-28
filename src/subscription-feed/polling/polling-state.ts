import { THUMBNAIL_WATCH_INTERVAL_MS } from "@/subscription-feed/dom/update/thumbnail-content-watch";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { isOnSubscriptionsPage } from "@/subscription-feed/utils/subscriptions-page";
import type { browseResultFrom } from "@/subscription-feed/youtube-api/parse-response";

export const INITIAL_POLL_DELAY_MS = 10 * 1000;
export const POLL_INTERVAL_MS = 5 * 1000;
export const METADATA_POLL_INTERVAL_MS = 10 * 1000;
export const PENDING_SNAPSHOT_STALE_MS = 5000;
export const ORPHAN_CLEANUP_INTERVAL_MS = 5000;

export type FeedPayload = NonNullable<ReturnType<typeof browseResultFrom>>;

type Timer = ReturnType<typeof setTimeout>;

interface MonitorState {
  lastSnapshot: Map<string, VideoSnapshot>;
  monitorMode: "feed" | "light" | "video" | null;
  isDomReady: boolean;
  isEnabled: boolean;
  isApplyingChanges: boolean;
  contentObserver: MutationObserver | undefined;
  orphanCleanupTimer: Timer | undefined;
  pendingApiSnapshots: FeedPayload | null;
  pendingApiSnapshotsTime: number;
  pollingDelayTimer: Timer | undefined;
  pollingTimer: Timer | undefined;
  pageLoadTime: number;
  metadataPollingTimer: Timer | undefined;
  isSubscriptionFetchInProgress: boolean;
  isSubscriptionChangePending: boolean;
  thumbnailContentHashes: Map<string, string>;
  lastThumbnailWatchTime: number;
}

export const state: MonitorState = {
  lastSnapshot: new Map(),
  monitorMode: null,
  isDomReady: false,
  isEnabled: true,
  isApplyingChanges: false,
  contentObserver: undefined,
  orphanCleanupTimer: undefined,
  pendingApiSnapshots: null,
  pendingApiSnapshotsTime: 0,
  pollingDelayTimer: undefined,
  pollingTimer: undefined,
  pageLoadTime: 0,
  metadataPollingTimer: undefined,
  isSubscriptionFetchInProgress: false,
  isSubscriptionChangePending: false,
  thumbnailContentHashes: new Map(),
  lastThumbnailWatchTime: 0
};

export function isFeedReady() {
  return isOnSubscriptionsPage() && state.isDomReady;
}

// One change to the page at a time: a pass that finds another one running is skipped.
export async function applyExclusively(applyChange: () => void | Promise<void>) {
  if (state.isApplyingChanges) {
    return;
  }

  state.isApplyingChanges = true;
  try {
    await applyChange();
  } finally {
    state.isApplyingChanges = false;
  }
}

export function claimThumbnailWatch() {
  const isWatchDue = Date.now() - state.lastThumbnailWatchTime >= THUMBNAIL_WATCH_INTERVAL_MS;
  if (isWatchDue) {
    state.lastThumbnailWatchTime = Date.now();
  }

  return isWatchDue;
}
