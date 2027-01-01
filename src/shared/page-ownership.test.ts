import { expect, test, vi } from "vitest";

import { takeOverPage } from "./page-ownership";

vi.stubGlobal("document", new EventTarget());

test("a new copy of a script retires the one before it, and no other script", () => {
  const monitor = takeOverPage("monitor");
  const interceptor = takeOverPage("interceptor");
  expect(monitor.aborted).toBe(false);
  const updatedMonitor = takeOverPage("monitor");
  expect(monitor.aborted).toBe(true);
  expect(updatedMonitor.aborted).toBe(false);
  expect(interceptor.aborted).toBe(false);
});
