import { expect, test, vi } from "vitest";

import { finishAll } from "./animations";

test("a failed write is reported only once the others have ended", async () => {
  const finishers: (() => void)[] = [];
  const onSettled = vi.fn<(error: unknown) => void>();
  const all = finishAll([
    Promise.reject(new Error("write failed")),
    new Promise<void>(resolve => finishers.push(resolve))
  ]).catch(onSettled);
  await new Promise(resolve => setImmediate(resolve));
  expect(onSettled).not.toHaveBeenCalled();
  finishers[0]?.();
  await all;
  expect(onSettled).toHaveBeenCalledOnce();
});
