import { beforeEach, expect, test, vi } from "vitest";

const SUBSCRIBED_ID = "UCkept";
const LEFT_ID = "UCleft";
const LEFT_HANDLE = "@left";

interface FakeItem {
  videoId: string;
  channelIds: string[];
}

interface SubscriptionQuery {
  subscribed: Map<string, string>;
  channelIds: string[];
}

interface FakeChannel {
  handle: string | null;
  isAvailable: boolean;
}

interface ShelfWrite {
  contents: FakeItem[];
}

const page = vi.hoisted(() => {
  const state: {
    shelfItems: FakeItem[];
    leftChannelIds: Set<string>;
  } = {
    shelfItems: [],
    leftChannelIds: new Set()
  };
  return state;
});
const writeShelf = vi.hoisted(() => vi.fn<(write: ShelfWrite) => Promise<void>>(async () => {}));
const fetchVideoChannel = vi.hoisted(() => vi.fn<() => Promise<FakeChannel>>());

vi.mock("./mirror-shelf-write", () => ({ writeShelf }));
vi.mock("./mirror-tiles", () => ({
  usableShelves: () => [
    {
      elShelf: {},
      title: "Shorts",
      contents: page.shelfItems
    }
  ]
}));
vi.mock("@/subscription-feed/dom/rich-item", () => ({
  channelIdsFromRichItem: (item: FakeItem) => item.channelIds,
  isCollaborativeRichItem: () => false,
  isSemiSubscribedRichItem: () => false,
  videoIdFromRichItem: (item: FakeItem | undefined) => item?.videoId ?? null
}));
vi.mock("@/subscription-feed/youtube-api/oembed", () => ({ fetchVideoChannel }));
vi.mock("@/subscription-feed/youtube-api/subscribed-channels", () => {
  function isLeftChannel(channelId: string) {
    return page.leftChannelIds.has(channelId);
  }
  return {
    isAnyChannelLeft: () => page.leftChannelIds.size > 0,
    isLeftChannel,
    isEveryChannelLeft: (channelIds: string[]) => channelIds.length > 0 && channelIds.every(isLeftChannel),
    isAnyChannelSubscribed: ({ subscribed, channelIds }: SubscriptionQuery) =>
      channelIds.some(channelId => subscribed.has(channelId)),
    resolveSubscribedChannels: async () =>
      new Map([
        [SUBSCRIBED_ID, "@kept"],
        [LEFT_ID, LEFT_HANDLE]
      ])
  };
});

function video(videoId: string) {
  return {
    richSectionRenderer: undefined,
    videoId,
    channelIds: [SUBSCRIBED_ID]
  };
}

function short(videoId: string) {
  return {
    videoId,
    channelIds: []
  };
}

function writtenVideoIds() {
  return writeShelf.mock.calls.map(([{ contents }]) => contents.map(({ videoId }) => videoId));
}

beforeEach(() => {
  vi.resetModules();
  writeShelf.mockClear();
  fetchVideoChannel.mockReset();
  page.leftChannelIds.clear();
});

test("a removal is made from what the shelf holds once its turn comes", async () => {
  const { requestShelfPrune } = await import("./mirror-shelf-prune");
  page.shelfItems = [short("gone"), video("kept")];
  fetchVideoChannel.mockImplementation(async () => {
    page.shelfItems = [...page.shelfItems, video("appended")];
    return {
      handle: null,
      isAvailable: false
    };
  });
  requestShelfPrune({
    apiContents: [video("kept")],
    signal: new AbortController().signal
  });
  await vi.waitFor(() => expect(writtenVideoIds()).toEqual([["kept", "appended"]]));
});

test("a removal waits for the write that is under way", async () => {
  const { requestShelfPrune } = await import("./mirror-shelf-prune");
  const { PageWrite, pageWrites } = await import("@/subscription-feed/page-writes");
  page.shelfItems = [short("gone")];
  fetchVideoChannel.mockResolvedValue({
    handle: null,
    isAvailable: false
  });
  const { signal } = new AbortController();
  const finishers: (() => void)[] = [];
  const feedWrite = pageWrites.enqueue({
    key: PageWrite.Feed,
    signal,
    run() {
      requestShelfPrune({
        apiContents: [video("kept")],
        signal
      });
      return new Promise<void>(resolve => finishers.push(resolve));
    }
  });
  await vi.waitFor(() => expect(fetchVideoChannel).toHaveBeenCalledOnce());
  await new Promise(resolve => setImmediate(resolve));
  expect(writeShelf).not.toHaveBeenCalled();
  finishers[0]?.();
  await feedWrite;
  await vi.waitFor(() => expect(writtenVideoIds()).toEqual([[]]));
});

test("a lookup cut off by leaving the page writes nothing and is asked again", async () => {
  const { requestShelfPrune } = await import("./mirror-shelf-prune");
  page.shelfItems = [short("gone")];
  const visit = new AbortController();
  fetchVideoChannel.mockImplementationOnce(async () => {
    visit.abort();
    return {
      handle: null,
      isAvailable: true
    };
  });
  requestShelfPrune({
    apiContents: [video("kept")],
    signal: visit.signal
  });
  await vi.waitFor(() => expect(visit.signal.aborted).toBe(true));
  fetchVideoChannel.mockResolvedValue({
    handle: null,
    isAvailable: false
  });
  requestShelfPrune({
    apiContents: [video("kept")],
    signal: new AbortController().signal
  });
  await vi.waitFor(() => expect(writtenVideoIds()).toEqual([[]]));
  expect(fetchVideoChannel).toHaveBeenCalledTimes(2);
});

test("a Short leaves with its channel without another lookup", async () => {
  const { dropLeftChannelShelfVideos, requestShelfPrune } = await import("./mirror-shelf-prune");
  const { signal } = new AbortController();
  page.shelfItems = [short("left"), video("kept")];
  fetchVideoChannel.mockResolvedValue({
    handle: LEFT_HANDLE,
    isAvailable: true
  });
  requestShelfPrune({
    apiContents: [video("kept")],
    signal
  });
  await vi.waitFor(() => expect(fetchVideoChannel).toHaveBeenCalledOnce());
  await new Promise(resolve => setImmediate(resolve));
  expect(writeShelf).not.toHaveBeenCalled();
  page.leftChannelIds.add(LEFT_ID);
  const removal = dropLeftChannelShelfVideos({ signal });
  expect(writtenVideoIds()).toEqual([["kept"]]);
  await removal;
  expect(fetchVideoChannel).toHaveBeenCalledOnce();
});
