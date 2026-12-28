import { applyUpdateUnlessHovered, type TileUpdate } from "@/subscription-feed/dom/update/apply-targeted";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

const IDLE_CALLBACK_TIMEOUT_MS = 500;
const LAZY_UPDATE_ROOT_MARGIN_PX = 300;

// Updates of off-screen tiles, applied once the tile scrolls near. A batch waits for an idle moment, so
// scrolling stays smooth.
const pendingUpdates = new Map<Element, Prettify<TileUpdate>>();
const dueUpdates: Prettify<TileUpdate>[] = [];
let intersectionObserver: IntersectionObserver | undefined;

function flushDueUpdates() {
  for (const update of dueUpdates.splice(0)) {
    // An update held off by hover is safe to drop: the poll kept the previous snapshot for deferred
    // videos, so the change re-detects and re-schedules on the next poll.
    applyUpdateUnlessHovered(update);
  }
}

function collectDueUpdates(entries: IntersectionObserverEntry[]) {
  for (const { isIntersecting, target } of entries) {
    const videoId = isIntersecting && videoIdFromElement(target);
    if (!videoId) {
      continue;
    }

    intersectionObserver?.unobserve(target);
    const pending = pendingUpdates.get(target);
    pendingUpdates.delete(target);

    // YouTube may have reused the tile for another video since the update was scheduled.
    if (pending?.fresh.videoId === videoId) {
      dueUpdates.push(pending);
    }
  }

  if (dueUpdates.length > 0) {
    requestIdleCallback(flushDueUpdates, { timeout: IDLE_CALLBACK_TIMEOUT_MS });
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

export function resetLazyUpdates() {
  pendingUpdates.clear();
  dueUpdates.length = 0;
  intersectionObserver?.disconnect();
}
