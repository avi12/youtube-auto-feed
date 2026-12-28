import { resetLazyUpdates } from "@/subscription-feed/dom/lazy/lazy-update";
import { readDomSnapshot } from "@/subscription-feed/dom/query/query";
import { RICH_SHELF_SELECTOR } from "@/subscription-feed/dom/selectors";
import { isDomContentReady, isGenericContentReady } from "@/subscription-feed/readiness";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import { isRichShelfData } from "@/subscription-feed/youtube-api/guards";

import { applyChanges } from "./polling-apply";
import { applySubscriptionChange, pollMetadata } from "./polling-fetch";
import { METADATA_POLL_INTERVAL_MS, PENDING_SNAPSHOT_STALE_MS, state } from "./polling-state";

function waitForPolymerToFinishRendering() {
  return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

async function rebuildBaselineFromDom() {
  // Polymer may still be rendering a collapsed shelf when the grid is ready, so each one gets time to settle
  for (const elShelf of document.querySelectorAll<PolymerElement>(RICH_SHELF_SELECTOR)) {
    const isCollapsedShelf = isRichShelfData(elShelf.data) && elShelf.data.isExpanded === false;
    if (isCollapsedShelf) {
      await waitForPolymerToFinishRendering();
    }
  }
  state.lastSnapshot = readDomSnapshot();
}

async function applyDomBaseline() {
  state.pageLoadTime = Date.now();
  resetLazyUpdates();
  await rebuildBaselineFromDom();

  const { pendingApiSnapshots } = state;
  if (pendingApiSnapshots) {
    state.pendingApiSnapshots = null;
    await applyChanges(pendingApiSnapshots);
    await rebuildBaselineFromDom();
  }

  await applySubscriptionChange();
}

function startOnceReady({ isReady, start }: { isReady: () => boolean; start: () => void }) {
  state.isDomReady = false;
  state.lastSnapshot.clear();

  function startIfReady() {
    if (isReady()) {
      state.contentObserver?.disconnect();
      state.isDomReady = true;
      start();
    }
  }

  startIfReady();

  if (!state.isDomReady) {
    state.contentObserver = new MutationObserver(startIfReady);
    state.contentObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
}

export function initializeFeedPage() {
  const isPendingPayloadFresh = Date.now() - state.pendingApiSnapshotsTime < PENDING_SNAPSHOT_STALE_MS;
  if (!isPendingPayloadFresh) {
    state.pendingApiSnapshots = null;
  }

  startOnceReady({
    isReady: isDomContentReady,
    start() {
      applyDomBaseline().catch(() => {});
    }
  });
}

function pollMetadataNow() {
  pollMetadata().catch(() => {});
}

export function startMetadataPolling() {
  state.metadataPollingTimer = setInterval(pollMetadataNow, METADATA_POLL_INTERVAL_MS);
}

// Light monitor for every page but the feed and the video pages: just the 10s metadata reconcile +
// thumbnail watch - no 5s feed poll, mirror, or orphan cleanup.
export function initializeGenericPage() {
  startOnceReady({
    isReady: isGenericContentReady,
    start() {
      pollMetadataNow();
      startMetadataPolling();
    }
  });
}
