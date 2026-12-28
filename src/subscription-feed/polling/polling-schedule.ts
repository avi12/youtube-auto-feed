import { applySubscriptionChange, fetchFreshVideos } from "./polling-fetch";
import { INITIAL_POLL_DELAY_MS, isFeedReady, POLL_INTERVAL_MS, state } from "./polling-state";

export function clearPolling() {
  clearTimeout(state.pollingDelayTimer);
  clearInterval(state.pollingTimer);
}

function poll() {
  fetchFreshVideos().catch(() => {});
}

export function restartPolling() {
  clearPolling();
  state.pollingDelayTimer = setTimeout(() => {
    poll();
    state.pollingTimer = setInterval(poll, POLL_INTERVAL_MS);
  }, INITIAL_POLL_DELAY_MS);
}

export function restartPollingAfter(refresh: () => Promise<void>) {
  clearPolling();
  refresh()
    .finally(restartPolling)
    .catch(() => {});
}

export function handlePageFocus() {
  if (!isFeedReady()) {
    return;
  }

  const isPollingPaused = document.hidden || !state.isEnabled;
  if (isPollingPaused) {
    clearPolling();
    return;
  }

  if (state.isSubscriptionChangePending) {
    restartPollingAfter(applySubscriptionChange);
    return;
  }

  const isWithinInitialDelay = Date.now() - state.pageLoadTime < INITIAL_POLL_DELAY_MS;
  if (isWithinInitialDelay) {
    restartPolling();
    return;
  }

  restartPollingAfter(fetchFreshVideos);
}
