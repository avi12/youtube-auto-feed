import type { SubscriptionChange } from "@/shared/messaging";
import { type Cell, createCell } from "@/shared/reactivity/cell";
import { isExtensionEnabled } from "@/subscription-feed/settings-state";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import type { browseResultFrom } from "@/subscription-feed/youtube-api/parse-response";

import { isTabVisible } from "./visit";

// What one visit to the subscriptions feed knows. It is made on arrival and dropped with the visit, so
// work left over from an earlier visit can only ever touch that visit's own session.

export type FeedPayload = NonNullable<ReturnType<typeof browseResultFrom>>;

export interface FeedSession {
  signal: AbortSignal;
  isReady: Cell<boolean>;
  /** When the feed on screen was last known to be as YouTube served it */
  readyAt: number;
  /** What the tiles show, for the next response to be compared with */
  snapshots: Map<string, VideoSnapshot>;
  newestTicket: number;
}

export interface FeedAnswer {
  payload: FeedPayload;
  ticket: number;
}

/** A feed response YouTube asked for itself, kept until the feed on screen can take it */
interface AnnouncedFeed extends FeedAnswer {
  receivedAt: number;
}

export const feedSession = createCell<FeedSession | null>(null);
export const announcedFeed = createCell<AnnouncedFeed | null>(null);
/** The newest subscribe or unsubscribe the feed does not show yet */
export const pendingSubscriptionChange = createCell<SubscriptionChange | null>(null);

// Responses can arrive in another order than they were asked for. Each request takes a ticket, and an
// answer older than one already taken is dropped.
let lastTicket = 0;

export function takeTicket() {
  return ++lastTicket;
}

/** Changes reach the feed only while it is rendered, looked at and switched on */
export function isFeedLive({ isReady }: FeedSession) {
  return isReady.get() && isTabVisible.get() && isExtensionEnabled();
}
