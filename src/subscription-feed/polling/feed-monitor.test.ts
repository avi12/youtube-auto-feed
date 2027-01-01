import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { defaultSettings } from "@/shared/settings";

const SETTLE_MS = 50;
const SLOW_FETCH_MS = 3000;

const page = vi.hoisted(() => {
  const pageDocument = Object.assign(new EventTarget(), {
    hidden: false,
    querySelectorAll: () => []
  });
  const location = { pathname: "/feed/subscriptions" };
  vi.stubGlobal("document", pageDocument);
  vi.stubGlobal("location", location);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestIdleCallback", (callback: () => void) => setTimeout(callback));
  return {
    document: pageDocument,
    location
  };
});

const dom = vi.hoisted(() => ({
  mirrorFromApi: vi.fn<(params: { apiContents: string[] }) => Promise<void>>(),
  dropUnsubscribedVideos: vi.fn(async () => {})
}));
const fetchInitialVideos = vi.hoisted(() => vi.fn());

vi.mock("@/subscription-feed/dom/mirror/mirror", () => dom);
vi.mock("@/subscription-feed/dom/cleanup/orphan-cleanup", () => ({ cleanOrphanedGridItems: vi.fn() }));
vi.mock("@/subscription-feed/dom/query/query", () => ({ readDomSnapshot: () => new Map() }));
vi.mock("@/subscription-feed/dom/update/thumbnail-content-watch", () => ({
  THUMBNAIL_WATCH_INTERVAL_MS: 600_000,
  reconcileVisibleThumbnails: vi.fn(async () => {})
}));
vi.mock("@/subscription-feed/readiness", () => ({ isDomContentReady: () => true }));
vi.mock("@/shared/settings-messaging", () => ({
  settingsMessenger: {}
}));
vi.mock("@/subscription-feed/youtube-api/fetch", () => ({ fetchInitialVideos }));
vi.mock("@/subscription-feed/youtube-api/parse-response", () => ({
  browseResultFrom: (response: unknown) => response
}));
vi.mock("@/subscription-feed/diff/metadata-diff", () => ({
  detectAndApplyMetadataChanges: () => ({ deferredVideoIds: new Set() }),
  withStickyWatchProgress: ({ fresh }: { fresh: unknown }) => fresh
}));

const { handleBrowseResponse } = await import("./feed-apply");
const { handleSubscriptionChange, startFeedMonitor } = await import("./feed-monitor");
const { pendingSubscriptionChange } = await import("./feed-session");
const { isTabVisible, visit } = await import("./visit");
const { settings } = await import("@/subscription-feed/settings-state");
const { INITIAL_POLL_DELAY_MS, POLL_INTERVAL_MS } = await import("./cadence");

const LEFT_CHANNEL = {
  channelIds: ["left"],
  isSubscribed: false
};

function feedNamed(name: string) {
  return {
    snapshots: [],
    apiContents: [name],
    hiddenVideoIds: new Set()
  };
}

function mirroredFeeds() {
  return dom.mirrorFromApi.mock.calls.map(([{ apiContents }]) => apiContents[0]);
}

function slowFetch(name: string) {
  return () => new Promise(resolve => setTimeout(() => resolve(feedNamed(name)), SLOW_FETCH_MS));
}

let feedVisit = new AbortController();

async function openFeed() {
  feedVisit = new AbortController();
  startFeedMonitor({
    visit: visit.get(),
    signal: feedVisit.signal
  });
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
}

beforeEach(async () => {
  vi.useFakeTimers();
  page.location.pathname = "/feed/subscriptions";
  isTabVisible.set(true);
  settings.set(defaultSettings());
  pendingSubscriptionChange.set(null);
  dom.mirrorFromApi.mockReset().mockResolvedValue();
  dom.dropUnsubscribedVideos.mockReset().mockResolvedValue();
  fetchInitialVideos.mockReset().mockResolvedValue(feedNamed("polled"));
  await openFeed();
});

afterEach(async () => {
  feedVisit.abort();
  await vi.runAllTimersAsync();
  vi.useRealTimers();
});

test("an answer that arrives after the viewer left the feed is not applied", async () => {
  fetchInitialVideos.mockImplementation(slowFetch("late"));
  await vi.advanceTimersByTimeAsync(INITIAL_POLL_DELAY_MS);
  expect(fetchInitialVideos).toHaveBeenCalledTimes(1);
  feedVisit.abort();
  await vi.advanceTimersByTimeAsync(INITIAL_POLL_DELAY_MS * 2);
  expect(fetchInitialVideos).toHaveBeenCalledTimes(1);
  expect(mirroredFeeds()).toEqual([]);
});

test("an answer older than the one YouTube announced meanwhile is dropped", async () => {
  fetchInitialVideos.mockImplementation(slowFetch("older"));
  await vi.advanceTimersByTimeAsync(INITIAL_POLL_DELAY_MS);
  handleBrowseResponse(feedNamed("newer"));
  await vi.advanceTimersByTimeAsync(SLOW_FETCH_MS);
  expect(mirroredFeeds()).toEqual(["newer"]);
});

test("an unsubscribe during a running write is shown once that write ends", async () => {
  dom.mirrorFromApi.mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, SLOW_FETCH_MS)));
  handleBrowseResponse(feedNamed("animating"));
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  handleSubscriptionChange(LEFT_CHANNEL);
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(dom.dropUnsubscribedVideos).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(SLOW_FETCH_MS);
  expect(dom.dropUnsubscribedVideos).toHaveBeenCalledTimes(1);
  expect(mirroredFeeds()).toEqual(["animating", "polled"]);
});

test("an unsubscribe heard while the tab is hidden waits for the viewer", async () => {
  isTabVisible.set(false);
  handleSubscriptionChange(LEFT_CHANNEL);
  await vi.advanceTimersByTimeAsync(INITIAL_POLL_DELAY_MS * 2);
  expect(dom.dropUnsubscribedVideos).not.toHaveBeenCalled();
  expect(fetchInitialVideos).not.toHaveBeenCalled();
  isTabVisible.set(true);
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(dom.dropUnsubscribedVideos).toHaveBeenCalledTimes(1);
  expect(pendingSubscriptionChange.get()).toBeNull();
});

test("switching the extension off drops the answer in flight, switching it on refreshes", async () => {
  fetchInitialVideos.mockImplementationOnce(slowFetch("unwanted"));
  await vi.advanceTimersByTimeAsync(INITIAL_POLL_DELAY_MS);
  settings.set({
    ...defaultSettings(),
    isExtensionEnabled: false
  });
  await vi.advanceTimersByTimeAsync(INITIAL_POLL_DELAY_MS);
  expect(mirroredFeeds()).toEqual([]);
  settings.set(defaultSettings());
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(mirroredFeeds()).toEqual(["polled"]);
});

test("slow answers never overlap", async () => {
  fetchInitialVideos.mockImplementation(
    () => new Promise(resolve => setTimeout(() => resolve(null), POLL_INTERVAL_MS * 2))
  );
  await vi.advanceTimersByTimeAsync(INITIAL_POLL_DELAY_MS + POLL_INTERVAL_MS);
  expect(fetchInitialVideos).toHaveBeenCalledTimes(1);
});
