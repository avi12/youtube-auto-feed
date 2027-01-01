import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { defaultSettings } from "@/shared/settings";

const SETTLE_MS = 50;

const settingsPage = vi.hoisted(() => {
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("location", { pathname: "/watch" });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const handlers: ((message: { data: unknown }) => void)[] = [];
  return {
    push(data: unknown) {
      for (const handler of handlers) {
        handler({ data });
      }
    },
    messenger: {
      onMessage(_type: string, handler: (message: { data: unknown }) => void) {
        handlers.push(handler);
        return () => {};
      },
      sendMessage: vi.fn()
    }
  };
});
const refreshVideoPage = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/shared/settings-messaging", () => ({ settingsMessenger: settingsPage.messenger }));
vi.mock("@/subscription-feed/dom/video-page", () => ({
  refreshVideoPage,
  resetVideoPageTracking: vi.fn()
}));
vi.mock("@/subscription-feed/dom/video-page/player-pictures", () => ({ isMainPlayerVideo: () => false }));
vi.mock("@/subscription-feed/dom/update/thumbnail-content-watch", () => ({ THUMBNAIL_WATCH_INTERVAL_MS: 600_000 }));
vi.mock("@/subscription-feed/utils/subscriptions-page", () => ({
  isOnSubscriptionsPage: () => false,
  isOnVideoPage: () => true,
  videoIdFromLocation: () => "video"
}));

const { initSettingsClient, isVideoPageUpdatesEnabled } = await import("@/subscription-feed/settings-state");
const { METADATA_POLL_INTERVAL_MS } = await import("./cadence");
const { startVideoPageMonitor } = await import("./video-page-monitor");
const { beginVisit, visit } = await import("./visit");

const SWITCHED_ON = {
  ...defaultSettings(),
  isVideoPageUpdatesEnabled: true
};

let videoVisit = new AbortController();

function openVideo() {
  beginVisit();
  videoVisit = new AbortController();
  startVideoPageMonitor({
    visit: visit.get(),
    signal: videoVisit.signal
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  refreshVideoPage.mockClear();
});

afterEach(() => {
  videoVisit.abort();
  vi.useRealTimers();
});

test("a push that beats the startup answer is not undone by it", async () => {
  settingsPage.messenger.sendMessage.mockResolvedValue(defaultSettings());
  initSettingsClient(new AbortController().signal);
  settingsPage.push(SWITCHED_ON);
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(isVideoPageUpdatesEnabled()).toBe(true);
});

test("switching the monitor on refreshes at once, switching it off stops it", async () => {
  settingsPage.push(defaultSettings());
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  openVideo();
  await vi.advanceTimersByTimeAsync(METADATA_POLL_INTERVAL_MS);
  expect(refreshVideoPage).not.toHaveBeenCalled();
  settingsPage.push(SWITCHED_ON);
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(refreshVideoPage).toHaveBeenCalledTimes(1);
  settingsPage.push(defaultSettings());
  await vi.advanceTimersByTimeAsync(METADATA_POLL_INTERVAL_MS * 2);
  expect(refreshVideoPage).toHaveBeenCalledTimes(1);
});

test("arriving on a video with the monitor already on waits a turn first", async () => {
  settingsPage.push(SWITCHED_ON);
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  openVideo();
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(refreshVideoPage).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(METADATA_POLL_INTERVAL_MS);
  expect(refreshVideoPage).toHaveBeenCalledTimes(1);
});
