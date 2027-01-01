import { expect, test } from "vitest";

import { createPictureClaim } from "./picture-claim";

test("the picture asked for last wins, whichever is ready first", () => {
  const elPicture = {};
  const claimOlder = createPictureClaim(elPicture);
  const claimNewer = createPictureClaim(elPicture);
  expect(claimOlder()).toBe(true);
  expect(claimNewer()).toBe(true);
  expect(claimOlder()).toBe(false);
  expect(claimNewer()).toBe(true);
});

test("a newer request that never asks to paint leaves the older one free to", () => {
  const elPicture = {};
  const claimOlder = createPictureClaim(elPicture);
  createPictureClaim(elPicture);
  expect(claimOlder()).toBe(true);
});

test("pictures of different elements do not compete", () => {
  const claimFirst = createPictureClaim({});
  const claimSecond = createPictureClaim({});
  expect(claimSecond()).toBe(true);
  expect(claimFirst()).toBe(true);
});
