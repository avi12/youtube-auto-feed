import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";

import { objectsIn } from "./find-in-response";
import { isChannelVideoPlayerRenderer, isLockupViewModel, isShortsLockupViewModel, isVideoRenderer } from "./guards";
import { parseLockupViewModel } from "./parse-lockup";
import { parseChannelVideoPlayer, parseRenderer, parseShortsLockupViewModel } from "./parse-video";

// Walk an arbitrary ytInitialData tree and collect every video-bearing renderer into one snapshot
// list, keyed off the wrapper key so unrelated videoId fields (menus, endpoints) are ignored. This
// powers the page-agnostic metadata updater - channel grids, channel home shelves and trailer,
// watch-page related, search, home feed - so each page type needs no bespoke structural parsing.
export function collectAllVideoSnapshots(data: unknown) {
  const snapshotById = new Map<string, Prettify<VideoSnapshot>>();

  function add(snapshot: VideoSnapshot | null) {
    if (snapshot && !snapshotById.has(snapshot.videoId)) {
      snapshotById.set(snapshot.videoId, snapshot);
    }
  }

  for (const {
    videoRenderer,
    gridVideoRenderer,
    lockupViewModel,
    shortsLockupViewModel,
    channelVideoPlayerRenderer
  } of objectsIn(data)) {
    for (const renderer of [videoRenderer, gridVideoRenderer]) {
      if (isVideoRenderer(renderer)) {
        add(parseRenderer(renderer));
      }
    }

    if (isLockupViewModel(lockupViewModel)) {
      add(parseLockupViewModel(lockupViewModel));
    }

    if (isShortsLockupViewModel(shortsLockupViewModel)) {
      add(parseShortsLockupViewModel(shortsLockupViewModel));
    }

    if (isChannelVideoPlayerRenderer(channelVideoPlayerRenderer)) {
      add(parseChannelVideoPlayer(channelVideoPlayerRenderer));
    }
  }

  return [...snapshotById.values()];
}
