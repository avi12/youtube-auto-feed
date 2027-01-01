import { expect, test } from "vitest";

import { createSerialQueue } from "./serial-queue";

const { signal: liveSignal } = new AbortController();

function createGate() {
  const gate = new AbortController();
  return {
    opened: new Promise<void>(resolve => {
      gate.signal.addEventListener("abort", () => resolve());
    }),
    open() {
      gate.abort();
    }
  };
}

test("runs one task at a time and keeps only the newest per key", async () => {
  const queue = createSerialQueue<string>();
  const gate = createGate();
  const events: string[] = [];
  const first = queue.enqueue({
    key: "feed",
    signal: liveSignal,
    async run() {
      events.push("first start");
      await gate.opened;
      events.push("first end");
    }
  });
  const outdated = queue.enqueue({
    key: "feed",
    signal: liveSignal,
    run() {
      events.push("outdated");
    }
  });
  const newest = queue.enqueue({
    key: "feed",
    signal: liveSignal,
    run() {
      events.push("newest");
    }
  });
  gate.open();
  expect(await Promise.all([first, outdated, newest])).toEqual([true, false, true]);
  expect(events).toEqual(["first start", "first end", "newest"]);
});

test("skips a task whose owner ended while it waited", async () => {
  const queue = createSerialQueue<string>();
  const gate = createGate();
  const owner = new AbortController();
  const blocking = queue.enqueue({
    key: "feed",
    signal: liveSignal,
    run: () => gate.opened
  });
  let isRun = false;
  const orphaned = queue.enqueue({
    key: "metadata",
    signal: owner.signal,
    run() {
      isRun = true;
    }
  });
  owner.abort();
  gate.open();
  expect(await Promise.all([blocking, orphaned])).toEqual([true, false]);
  expect(isRun).toBe(false);
});

test("a failing task does not stop the ones after it", async () => {
  const queue = createSerialQueue<string>();
  const failing = queue.enqueue({
    key: "feed",
    signal: liveSignal,
    run() {
      throw new Error("broken");
    }
  });
  const next = queue.enqueue({
    key: "metadata",
    signal: liveSignal,
    run() {}
  });
  expect(await Promise.all([failing, next])).toEqual([false, true]);
});
