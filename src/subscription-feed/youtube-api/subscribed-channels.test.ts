import { beforeEach, expect, test, vi } from "vitest";

const KEPT_ID = "UCkept";
const NEW_ID = "UCnew";

const postInnerTube = vi.hoisted(() => vi.fn<(params: { signal: AbortSignal }) => Promise<unknown>>());
vi.mock("./innertube-request", () => ({
  InnerTubeEndpoint: {
    Guide: "guide"
  },
  postInnerTube
}));
vi.mock("./find-in-response", () => ({
  linkedChannels: (channelIds: string[] | null) => new Map((channelIds ?? []).map(channelId => [channelId, null]))
}));

// The guide answers in the order the test picks, whether or not its request was given up on
function holdGuideAnswers() {
  const answers: ((channelIds: string[] | null) => void)[] = [];
  postInnerTube.mockImplementation(() => new Promise(resolve => answers.push(resolve)));
  return answers;
}

beforeEach(() => {
  vi.resetModules();
  postInnerTube.mockReset();
});

test("a guide requested before a new subscription is neither returned nor cached", async () => {
  const { recordSubscriptionChange, resolveSubscribedChannels } = await import("./subscribed-channels");
  const answers = holdGuideAnswers();
  const early = resolveSubscribedChannels();
  recordSubscriptionChange({
    channelIds: [NEW_ID],
    isSubscribed: true
  });
  const late = resolveSubscribedChannels();
  answers[1]?.([KEPT_ID, NEW_ID]);
  expect([...((await late)?.keys() ?? [])]).toEqual([KEPT_ID, NEW_ID]);

  answers[0]?.([KEPT_ID]);
  expect(await early).toBeNull();
  expect((await resolveSubscribedChannels())?.has(NEW_ID)).toBe(true);
  expect(postInnerTube).toHaveBeenCalledTimes(2);
});

test("giving up on an outdated guide does not hold back the next request", async () => {
  const { recordSubscriptionChange, resolveSubscribedChannels } = await import("./subscribed-channels");
  const answers = holdGuideAnswers();
  const early = resolveSubscribedChannels();
  recordSubscriptionChange({
    channelIds: [NEW_ID],
    isSubscribed: true
  });
  expect(postInnerTube.mock.calls[0]?.[0].signal.aborted).toBe(true);
  answers[0]?.(null);
  expect(await early).toBeNull();

  const late = resolveSubscribedChannels();
  answers[1]?.([NEW_ID]);
  expect((await late)?.has(NEW_ID)).toBe(true);
});

test("a channel left while the guide was on its way is taken out of the answer", async () => {
  const { recordSubscriptionChange, resolveSubscribedChannels } = await import("./subscribed-channels");
  const answers = holdGuideAnswers();
  const pending = resolveSubscribedChannels();
  recordSubscriptionChange({
    channelIds: [NEW_ID],
    isSubscribed: false
  });
  answers[0]?.([KEPT_ID, NEW_ID]);
  expect([...((await pending)?.keys() ?? [])]).toEqual([KEPT_ID]);
});
