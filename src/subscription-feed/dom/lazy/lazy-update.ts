import { applyUpdateUnlessHovered, type TileUpdate } from "@/subscription-feed/dom/update/apply-targeted";
import { PageWrite, pageWrites } from "@/subscription-feed/page-writes";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

const IDLE_CALLBACK_TIMEOUT_MS = 500;
const LAZY_UPDATE_ROOT_MARGIN_PX = 300;

// Updates of off-screen tiles, applied once the tile scrolls near. A batch waits for an idle moment, so
// scrolling stays smooth.
const pendingUpdates = new Map<Element, Prettify<TileUpdate>>();
const dueUpdates = new Map<Element, Prettify<TileUpdate>>();
let intersectionObserver: IntersectionObserver | undefined;

function flushDueUpdates() {
  const updates = [...dueUpdates.values()];
  dueUpdates.clear();
  for (const update of updates) {
    // An update for a reused tile, or one held off by hover, is safe to drop: the poll kept the previous
    // snapshot for deferred videos, so the change re-detects and re-schedules on the next poll.
    if (isShowingUpdatedVideo(update)) {
      applyUpdateUnlessHovered(update);
    }
  }
}

// The task takes every due update, so a batch replaced while it waits is not lost.
function queueDueUpdates() {
  pageWrites
    .enqueue({
      key: PageWrite.LazyTiles,
      run: flushDueUpdates
    })
    .catch(() => {});
}

// YouTube may have reused the tile for another video since the update was scheduled.
function isShowingUpdatedVideo({ elItem, fresh }: Prettify<TileUpdate>) {
  return videoIdFromElement(elItem) === fresh.videoId;
}

function collectDueUpdates(entries: IntersectionObserverEntry[]) {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) {
      continue;
    }

    intersectionObserver?.unobserve(target);
    const pending = pendingUpdates.get(target);
    pendingUpdates.delete(target);

    if (pending) {
      dueUpdates.set(target, pending);
    }
  }

  if (dueUpdates.size > 0) {
    requestIdleCallback(queueDueUpdates, { timeout: IDLE_CALLBACK_TIMEOUT_MS });
  }
}

export function scheduleLazyUpdate({ elItem, fresh, previous }: Prettify<TileUpdate>) {
  const pending = pendingUpdates.get(elItem);
  const isSameVideoPending = pending?.fresh.videoId === fresh.videoId;
  pendingUpdates.set(elItem, {
    elItem,
    fresh,
    // The tile still shows what it did before the first of its deferred updates.
    previous: isSameVideoPending ? pending.previous : previous
  });
  intersectionObserver ??= new IntersectionObserver(collectDueUpdates, {
    rootMargin: `0px 0px ${LAZY_UPDATE_ROOT_MARGIN_PX}px 0px`
  });
  intersectionObserver.observe(elItem);
}

// A newer update is being applied to the tile directly, so an older one must not land after it.
export function cancelLazyUpdate(elItem: HTMLElement) {
  pendingUpdates.delete(elItem);
  dueUpdates.delete(elItem);
  intersectionObserver?.unobserve(elItem);
}

export function resetLazyUpdates() {
  pendingUpdates.clear();
  dueUpdates.clear();
  intersectionObserver?.disconnect();
}
