import { expect, test } from "vitest";

import { createCell, createEffect } from "./cell";

test("aborts the previous run before the next one starts", () => {
  const { signal } = new AbortController();
  const page = createCell("feed");
  const events: string[] = [];
  createEffect({
    select: page.get,
    signal,
    run({ value, signal: runSignal }) {
      events.push(`start ${value}`);
      runSignal.addEventListener("abort", () => events.push(`stop ${value}`));
    }
  });
  page.set("video");
  expect(events).toEqual(["start feed", "stop feed", "start video"]);
});

test("stays quiet while the selected value is unchanged", () => {
  const { signal } = new AbortController();
  const count = createCell(1);
  const parities: boolean[] = [];
  createEffect({
    select: () => count.get() % 2 === 0,
    signal,
    run: ({ value }) => parities.push(value)
  });
  count.set(3);
  count.set(4);
  expect(parities).toEqual([false, true]);
});

test("ends nested effects with the run that made them", () => {
  const owner = new AbortController();
  const page = createCell("feed");
  const isVisible = createCell(true);
  const seen: string[] = [];
  createEffect({
    select: page.get,
    signal: owner.signal,
    run({ value, signal }) {
      createEffect({
        select: isVisible.get,
        signal,
        run: ({ value: isShown }) => seen.push(`${value} ${isShown}`)
      });
    }
  });
  page.set("video");
  isVisible.set(false);
  owner.abort();
  isVisible.set(true);
  expect(seen).toEqual(["feed true", "video true", "video false"]);
});

test("a change made by an effect settles without nesting runs", () => {
  const { signal } = new AbortController();
  const requested = createCell(0);
  const applied = createCell(0);
  const depths: number[] = [];
  let depth = 0;
  createEffect({
    select: requested.get,
    signal,
    run({ value }) {
      depth++;
      applied.set(value);
      depths.push(depth);
      depth--;
    }
  });
  createEffect({
    select: applied.get,
    signal,
    run({ value }) {
      if (value === 1) {
        requested.set(2);
      }
    }
  });
  requested.set(1);
  expect(applied.get()).toBe(2);
  expect(depths).toEqual([1, 1, 1]);
});
