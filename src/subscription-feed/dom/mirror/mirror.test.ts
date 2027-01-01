import { beforeEach, expect, test, vi } from "vitest";

interface FakeItem {
  videoId: string;
}

interface FlipParams {
  newContents: FakeItem[];
  isWriteWanted: () => boolean;
}

const page = vi.hoisted(() => {
  const contents: FakeItem[] = [];
  return {
    elGrid: {
      set: vi.fn<(path: string, contents: FakeItem[]) => void>()
    },
    contents,
    whileImagesLoad() {}
  };
});
const setContentsWithFlip = vi.hoisted(() => vi.fn<(params: FlipParams) => Promise<void>>(async () => {}));

vi.mock("@/subscription-feed/dom/feed-grid", () => ({
  readFeedGrid: () => ({
    elGrid: page.elGrid,
    contents: page.contents
  })
}));
vi.mock("@/subscription-feed/dom/new-badge/new-badge", () => ({
  markVideosAsNew() {},
  withNewBadges: (contents: FakeItem[]) => contents
}));
vi.mock("@/subscription-feed/dom/rich-item", () => ({
  channelIdsFromRichItem: () => [],
  isCollaborativeRichItem: () => false,
  isSemiSubscribedRichItem: () => false,
  thumbnailUrlFromRichItem: () => "",
  videoIdFromRichItem: (item: FakeItem | undefined) => item?.videoId ?? null
}));
vi.mock("@/subscription-feed/settings-state", () => ({ isAnimationsEnabled: () => true }));
vi.mock("./mirror-flip", () => ({ setContentsWithFlip }));
vi.mock("./mirror-images", () => ({
  awaitImagesReady: async () => page.whileImagesLoad(),
  async repaintInsertedThumbnails() {}
}));
vi.mock("./mirror-open-menu", () => ({ alignOpenMenuToItsVideo() {} }));
vi.mock("./mirror-shelf-prune", () => ({
  async dropLeftChannelShelfVideos() {},
  requestShelfPrune() {}
}));
vi.mock("./mirror-shelf-semi-sub", () => ({ async mirrorSemiSubscribedShelfVideos() {} }));

const { mirrorFromApi } = await import("./mirror");

const KEPT = {
  richSectionRenderer: undefined,
  videoId: "kept"
};
const ADDED = {
  richSectionRenderer: undefined,
  videoId: "added"
};

function mirror(signal = new AbortController().signal) {
  return mirrorFromApi({
    apiContents: [ADDED, KEPT],
    hiddenVideoIds: new Set(),
    signal
  });
}

beforeEach(() => {
  setContentsWithFlip.mockClear();
  page.contents = [KEPT];
  page.whileImagesLoad = () => {};
});

test("a new video is written while the grid stays as it was read", async () => {
  await mirror();
  const [flip] = setContentsWithFlip.mock.calls[0] ?? [];
  expect(flip?.newContents.map(({ videoId }) => videoId)).toEqual(["added", "kept"]);
  expect(flip?.isWriteWanted()).toBe(true);
});

test("a page YouTube appends to the same array while pictures load is not overwritten", async () => {
  page.whileImagesLoad = () => {
    page.contents.push({ videoId: "scrolled" });
  };
  await mirror();
  expect(setContentsWithFlip).not.toHaveBeenCalled();
});

test("a page appended during the animation's first frames calls its write off", async () => {
  await mirror();
  page.contents.push({ videoId: "scrolled" });
  expect(setContentsWithFlip.mock.calls[0]?.[0].isWriteWanted()).toBe(false);
});

test("nothing is written once the page visit is over", async () => {
  const visit = new AbortController();
  page.whileImagesLoad = () => visit.abort();
  await mirror(visit.signal);
  expect(setContentsWithFlip).not.toHaveBeenCalled();
});
