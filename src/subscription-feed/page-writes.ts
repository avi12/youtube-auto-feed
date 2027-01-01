import { createSerialQueue } from "@/shared/reactivity/serial-queue";

// Everything that changes the page's feed or video page goes through this one queue, so no write ever sees
// another one half done. Only writing belongs in a task: requests are made before it is queued, and the
// task reads the page again when its turn comes.

/** What a write changes; a newer write of the same kind replaces one still waiting */
export enum PageWrite {
  Baseline = "baseline",
  LeftChannels = "left-channels",
  Feed = "feed",
  Metadata = "metadata",
  LazyTiles = "lazy-tiles",
  ShelfPrune = "shelf-prune",
  OrphanCleanup = "orphan-cleanup",
  VideoPage = "video-page",
  Badge = "badge"
}

export const pageWrites = createSerialQueue<PageWrite>();
