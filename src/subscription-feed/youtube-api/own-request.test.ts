import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { sendOwnRequest } from "./own-request";

const LONGER_THAN_TIMEOUT_MS = 60 * 1000;

function rejectOnAbort(signal: AbortSignal | null | undefined) {
  return new Promise<never>((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });
}

function stubHangingFetch() {
  const fetchStub = vi.fn((_url: string, init?: RequestInit) => rejectOnAbort(init?.signal));
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

function stubHangingBody() {
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    const body = new ReadableStream({
      start(controller) {
        init?.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
      }
    });
    return new Response(body);
  });
}

function readText(response: Response) {
  return response.text();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test.each([
  ["connection", stubHangingFetch],
  ["body", stubHangingBody]
])("a hanging %s ends at the timeout", async (_part, stubFetch) => {
  stubFetch();
  const pending = sendOwnRequest({
    url: "/feed",
    read: readText,
    signal: new AbortController().signal
  });
  await vi.advanceTimersByTimeAsync(LONGER_THAN_TIMEOUT_MS);
  expect(await pending).toBeNull();
});

test("the owner's abort ends the request and releases its timer", async () => {
  stubHangingFetch();
  const owner = new AbortController();
  const pending = sendOwnRequest({
    url: "/feed",
    read: readText,
    signal: owner.signal
  });
  owner.abort();
  expect(await pending).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

test("nothing is sent for an owner that already ended", async () => {
  const fetchStub = stubHangingFetch();
  const result = await sendOwnRequest({
    url: "/feed",
    read: readText,
    signal: AbortSignal.abort()
  });
  expect(result).toBeNull();
  expect(fetchStub).not.toHaveBeenCalled();
});
