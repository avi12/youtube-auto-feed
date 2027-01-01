import { expect, test, vi } from "vitest";

import { PageWrite, pageWrites } from "@/subscription-feed/page-writes";
import { LockupContentType } from "@/subscription-feed/types/innertube";

const VIDEO_ID = "fresh";

const grid = vi.hoisted(() => {
  const contents: object[] = [];
  return {
    contents,
    set: vi.fn<(path: string, contents: object[]) => void>()
  };
});

vi.mock("@/shared/dom-guards", () => ({ isElement: () => true }));
vi.mock("./new-badge-text", () => ({ newBadgeText: () => "New" }));
vi.mock("@/subscription-feed/dom/feed-grid", () => ({
  readFeedGrid: () => ({
    elGrid: grid,
    contents: grid.contents
  })
}));
vi.mock("@/subscription-feed/dom/rich-item", () => ({ videoIdFromRichItem: () => VIDEO_ID }));
vi.mock("@/subscription-feed/utils/video-id", () => ({
  videoIdFromElement: () => VIDEO_ID,
  videoIdFromLockup: ({ contentId }: { contentId: string }) => contentId
}));

const { markVideosAsNew, startNewBadgeDismissal, withNewBadges } = await import("./new-badge");

const item = {
  richItemRenderer: {
    content: {
      lockupViewModel: {
        contentId: VIDEO_ID,
        contentType: LockupContentType.Shorts,
        contentImage: {
          thumbnailViewModel: {
            overlays: []
          }
        }
      }
    }
  }
};

test("a badge dismissed during a feed write is taken off after that write", async () => {
  const pressListeners: ((event: object) => void)[] = [];
  vi.stubGlobal("document", {
    addEventListener: (_type: string, listener: (event: object) => void) => pressListeners.push(listener)
  });
  startNewBadgeDismissal(new AbortController().signal);
  markVideosAsNew({
    contents: [item],
    previousInlineIds: new Set()
  });
  const badgedContents = withNewBadges([item]);
  const finishers: (() => void)[] = [];
  const { signal } = new AbortController();
  const feedWrite = pageWrites.enqueue({
    key: PageWrite.Feed,
    signal,
    async run() {
      await new Promise<void>(resolve => finishers.push(resolve));
      grid.contents = badgedContents;
    }
  });

  pressListeners[0]?.({
    target: {
      closest: () => ({})
    }
  });
  expect(grid.set).not.toHaveBeenCalled();

  finishers[0]?.();
  await feedWrite;
  await vi.waitFor(() => expect(grid.set).toHaveBeenCalledWith("data.contents", [item]));
});
