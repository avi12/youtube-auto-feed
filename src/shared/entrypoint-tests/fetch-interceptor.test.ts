import { afterEach, beforeEach, expect, test, vi } from "vitest";

const BROWSE_URL = "https://www.youtube.com/youtubei/v1/browse";
const FEED_REQUEST = {
  method: "POST",
  body: JSON.stringify({ browseId: "FEsubscriptions" })
};

const sendMessage = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/shared/feed-messaging", () => ({
  feedMessenger: {
    sendMessage
  }
}));
vi.mock("@/shared/messaging", () => ({
  ytafChannel: {
    sendMessage: vi.fn()
  }
}));

function createHeldResponse(name: string) {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  return {
    response: new Response(readable),
    async finish() {
      const writer = writable.getWriter();
      await writer.write(new TextEncoder().encode(JSON.stringify({ name })));
      await writer.close();
    }
  };
}

async function interceptFetch(responses: Response[]) {
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("fetch", async () => responses.shift());
  vi.stubGlobal("defineContentScript", ({ main }: { main: () => void }) => main());
  await import("@/entrypoints/fetch-interceptor.content");
}

beforeEach(() => {
  vi.resetModules();
  sendMessage.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a feed response that finishes after a newer one is not mirrored", async () => {
  const older = createHeldResponse("older");
  const newer = createHeldResponse("newer");
  await interceptFetch([older.response, newer.response]);
  const olderForPage = await fetch(BROWSE_URL, FEED_REQUEST);
  const newerForPage = await fetch(BROWSE_URL, FEED_REQUEST);

  const [newerData] = await Promise.all([newerForPage.json(), newer.finish()]);
  await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith("browseResponse", { name: "newer" }));
  const [olderData] = await Promise.all([olderForPage.json(), older.finish()]);
  await new Promise(resolve => setTimeout(resolve, 0));

  expect([olderData, newerData]).toEqual([{ name: "older" }, { name: "newer" }]);
  expect(sendMessage).toHaveBeenCalledTimes(1);
});

test("a response that cannot be copied still reaches the page", async () => {
  const response = new Response("{}");
  await response.text();
  await interceptFetch([response]);
  expect(await fetch(BROWSE_URL, FEED_REQUEST)).toBe(response);
  expect(sendMessage).not.toHaveBeenCalled();
});
