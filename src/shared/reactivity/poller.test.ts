import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { startPoller } from "./poller";

const INTERVAL_MS = 1000;
const SLOW_RUN_MS = 2500;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function startSlowPoller(signal: AbortSignal) {
  const counts = {
    started: 0,
    running: 0,
    mostRunning: 0
  };
  const poller = startPoller({
    intervalMs: INTERVAL_MS,
    firstDelayMs: 0,
    signal,
    async run() {
      counts.started++;
      counts.running++;
      counts.mostRunning = Math.max(counts.mostRunning, counts.running);
      await new Promise(resolve => setTimeout(resolve, SLOW_RUN_MS));
      counts.running--;
    }
  });
  return {
    counts,
    poller
  };
}

test("a slow turn is never overlapped, not even by runNow", async () => {
  const { counts, poller } = startSlowPoller(new AbortController().signal);
  await vi.advanceTimersByTimeAsync(INTERVAL_MS);
  poller.runNow();
  await vi.advanceTimersByTimeAsync(SLOW_RUN_MS);
  expect(counts.started).toBe(2);
  expect(counts.mostRunning).toBe(1);
});

test("an abort during a turn schedules no further one", async () => {
  const owner = new AbortController();
  const { counts, poller } = startSlowPoller(owner.signal);
  await vi.advanceTimersByTimeAsync(INTERVAL_MS);
  owner.abort();
  poller.runNow();
  await vi.advanceTimersByTimeAsync(SLOW_RUN_MS * 2);
  expect(counts.started).toBe(1);
});
