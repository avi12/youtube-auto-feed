import { beforeEach, expect, test, vi } from "vitest";

import { findDeletedRelated, resetRelatedRemovalTracking } from "./related-removal";

const { fetchVideoChannel } = vi.hoisted(() => ({ fetchVideoChannel: vi.fn() }));

vi.mock("@/subscription-feed/youtube-api/oembed", () => ({ fetchVideoChannel }));
vi.mock("@/subscription-feed/settings-state", () => ({ isAnimationsEnabled: () => false }));
vi.mock("./related-list", () => ({ readRelatedTiles: () => new Map([["gone", {}]]) }));

const POLLS_BEFORE_PROBE = 3;
const freshVideoIds = new Set<string>();
const { signal: liveSignal } = new AbortController();

async function pollUntilProbe(signal: AbortSignal) {
  for (let iPoll = 1; iPoll < POLLS_BEFORE_PROBE; iPoll++) {
    await findDeletedRelated({
      freshVideoIds,
      signal
    });
  }
  return findDeletedRelated({
    freshVideoIds,
    signal
  });
}

beforeEach(() => {
  fetchVideoChannel.mockReset();
  resetRelatedRemovalTracking();
});

test("reports a video once it stayed away and is confirmed gone", async () => {
  fetchVideoChannel.mockResolvedValue({ isAvailable: false });
  expect([...(await pollUntilProbe(liveSignal))]).toEqual(["gone"]);
  expect(fetchVideoChannel).toHaveBeenCalledTimes(1);
});

test("a probe that outlives its page leaves the next page's tracking alone", async () => {
  const probe = new AbortController();
  fetchVideoChannel.mockReturnValueOnce(
    new Promise(resolve => {
      probe.signal.addEventListener("abort", () => resolve({ isAvailable: true }));
    })
  );
  const lateProbe = pollUntilProbe(liveSignal);
  await vi.waitFor(() => expect(fetchVideoChannel).toHaveBeenCalledTimes(1));
  resetRelatedRemovalTracking();
  probe.abort();
  await lateProbe;

  fetchVideoChannel.mockResolvedValue({ isAvailable: false });
  expect([...(await pollUntilProbe(liveSignal))]).toEqual(["gone"]);
});

test("an aborted probe does not count as a confirmation", async () => {
  const visit = new AbortController();
  fetchVideoChannel.mockImplementationOnce(async () => {
    visit.abort();
    return { isAvailable: true };
  });
  expect((await pollUntilProbe(visit.signal)).size).toBe(0);

  fetchVideoChannel.mockResolvedValue({ isAvailable: false });
  const deleted = await findDeletedRelated({
    freshVideoIds,
    signal: liveSignal
  });
  expect([...deleted]).toEqual(["gone"]);
});
