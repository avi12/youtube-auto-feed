import { beforeEach, expect, test, vi } from "vitest";

import type { FeedSettings } from "@/shared/settings";

const STORED: FeedSettings = {
  isExtensionEnabled: true,
  isAnimationsEnabled: true,
  isVideoPageUpdatesEnabled: false
};

const mocks = vi.hoisted(() => ({
  watchers: new Map<string, (value: boolean | null) => void>(),
  answers: new Map<string, () => unknown>(),
  sendMessage: vi.fn(async () => {}),
  loadStoredSettings: vi.fn<() => Promise<FeedSettings>>()
}));
vi.mock("#imports", () => ({
  storage: {
    watch(key: string, watcher: (value: boolean | null) => void) {
      mocks.watchers.set(key, watcher);
      return () => mocks.watchers.delete(key);
    }
  }
}));
vi.mock("@/shared/settings-storage", () => ({ loadStoredSettings: mocks.loadStoredSettings }));
vi.mock("@/shared/settings-messaging", () => ({
  settingsMessenger: {
    onMessage(type: string, answer: () => unknown) {
      mocks.answers.set(type, answer);
      return () => mocks.answers.delete(type);
    },
    sendMessage: mocks.sendMessage
  }
}));

interface FakeContext {
  isValid: boolean;
  onInvalidated: (stop: () => void) => void;
}

const context = {
  isValid: true,
  stops: new Array<() => void>(),
  onInvalidated(stop: () => void) {
    context.stops.push(stop);
  }
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

test("a setting changed while the stored ones load wins over the loaded value", async () => {
  const finishLoading: ((settings: FeedSettings) => void)[] = [];
  mocks.loadStoredSettings.mockReturnValue(new Promise(resolve => finishLoading.push(resolve)));
  const runs: Promise<void>[] = [];
  vi.stubGlobal("defineContentScript", ({ main }: { main: (fake: FakeContext) => Promise<void> }) =>
    runs.push(main(context))
  );
  await import("@/entrypoints/settings-bridge.content");

  mocks.watchers.get("sync:isExtensionEnabled")?.(false);
  expect(mocks.answers.get("getSettings")?.()).toBeNull();
  expect(mocks.sendMessage).not.toHaveBeenCalled();

  finishLoading[0]?.(STORED);
  await Promise.all(runs);
  const expected = {
    ...STORED,
    isExtensionEnabled: false
  };
  expect(mocks.answers.get("getSettings")?.()).toEqual(expected);
  expect(mocks.sendMessage).toHaveBeenLastCalledWith("settingsChanged", expected);

  mocks.watchers.get("sync:isExtensionEnabled")?.(true);
  expect(mocks.sendMessage).toHaveBeenLastCalledWith("settingsChanged", STORED);

  for (const stop of context.stops) {
    stop();
  }
  expect(mocks.answers.size + mocks.watchers.size).toBe(0);
});
