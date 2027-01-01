import { beforeEach, expect, test, vi } from "vitest";

import type { TileUpdate } from "@/subscription-feed/dom/update/apply-targeted";

import { cancelLazyUpdate, resetLazyUpdates, scheduleLazyUpdate } from "./lazy-update";

const { applyUpdateUnlessHovered, shownVideoIds } = vi.hoisted(() => ({
  applyUpdateUnlessHovered: vi.fn(),
  shownVideoIds: new Map<object, string>()
}));

vi.mock("@/subscription-feed/dom/update/apply-targeted", () => ({ applyUpdateUnlessHovered }));
vi.mock("@/subscription-feed/utils/video-id", () => ({
  videoIdFromElement: (elItem: object) => shownVideoIds.get(elItem)
}));

let reportIntersections: ((entries: object[]) => void) | undefined;
let runIdle: (() => void) | undefined;

class FakeIntersectionObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();

  constructor(report: (entries: object[]) => void) {
    reportIntersections = report;
  }
}

vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
vi.stubGlobal("requestIdleCallback", (flush: () => void) => {
  runIdle = flush;
});

function scheduleUpdate() {
  const update: TileUpdate = Object.assign(Object.create(null), {
    elItem: {},
    fresh: {
      videoId: "video"
    },
    previous: {
      videoId: "video"
    }
  });
  shownVideoIds.set(update.elItem, "video");
  scheduleLazyUpdate(update);
  return update.elItem;
}

function scrollNear(target: HTMLElement) {
  reportIntersections?.([
    {
      isIntersecting: true,
      target
    }
  ]);
}

beforeEach(() => {
  applyUpdateUnlessHovered.mockClear();
  resetLazyUpdates();
});

test("applies an update once its tile is near and the page is idle", () => {
  scrollNear(scheduleUpdate());
  expect(applyUpdateUnlessHovered).not.toHaveBeenCalled();
  runIdle?.();
  expect(applyUpdateUnlessHovered).toHaveBeenCalledTimes(1);
});

test("drops a due update when the tile was reused, updated directly or reset before the idle moment", () => {
  const elReused = scheduleUpdate();
  const elUpdated = scheduleUpdate();
  scrollNear(elReused);
  scrollNear(elUpdated);
  shownVideoIds.set(elReused, "other");
  cancelLazyUpdate(elUpdated);
  runIdle?.();
  expect(applyUpdateUnlessHovered).not.toHaveBeenCalled();

  scrollNear(scheduleUpdate());
  resetLazyUpdates();
  runIdle?.();
  expect(applyUpdateUnlessHovered).not.toHaveBeenCalled();
});
