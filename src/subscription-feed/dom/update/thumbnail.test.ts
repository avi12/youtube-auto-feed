import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { crossfadeThumbnail } from "./thumbnail";

vi.mock("@/subscription-feed/settings-state", () => ({ isAnimationsEnabled: () => false }));

const OLD_URL = "https://example.test/old.jpg";
const FIRST_URL = "https://example.test/first.jpg";
const SECOND_URL = "https://example.test/second.jpg";

const finishDecodeByUrl = new Map<string, () => void>();

class FakeImage {
  src = "";

  async decode() {
    await new Promise<void>(resolve => {
      finishDecodeByUrl.set(this.src, resolve);
    });
  }
}

function createPaintedImg() {
  const elImg: HTMLImageElement = Object.assign(Object.create(null), {
    src: OLD_URL,
    currentSrc: OLD_URL,
    parentElement: null,
    async decode() {}
  });
  return elImg;
}

beforeEach(() => {
  finishDecodeByUrl.clear();
  vi.stubGlobal("Image", FakeImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("an older picture that decodes last does not replace the newer one", async () => {
  const elImg = createPaintedImg();
  const older = crossfadeThumbnail({
    elImg,
    src: FIRST_URL,
    isStillShown: () => true
  });
  const newer = crossfadeThumbnail({
    elImg,
    src: SECOND_URL,
    isStillShown: () => true
  });
  finishDecodeByUrl.get(SECOND_URL)?.();
  expect(await newer).toBe(true);
  finishDecodeByUrl.get(FIRST_URL)?.();
  expect(await older).toBe(false);
  expect(elImg.src).toBe(SECOND_URL);
});

test("a tile reused while the picture decodes keeps its own picture", async () => {
  const elImg = createPaintedImg();
  let isShown = true;
  const swap = crossfadeThumbnail({
    elImg,
    src: FIRST_URL,
    isStillShown: () => isShown
  });
  isShown = false;
  finishDecodeByUrl.get(FIRST_URL)?.();
  expect(await swap).toBe(false);
  expect(elImg.src).toBe(OLD_URL);
});

test("a swap that is outdated from the start leaves the current one free to paint", async () => {
  const elImg = createPaintedImg();
  const current = crossfadeThumbnail({
    elImg,
    src: SECOND_URL,
    isStillShown: () => true
  });
  const outdated = crossfadeThumbnail({
    elImg,
    src: FIRST_URL,
    isStillShown: () => false
  });
  expect(await outdated).toBe(false);
  finishDecodeByUrl.get(SECOND_URL)?.();
  expect(await current).toBe(true);
  expect(elImg.src).toBe(SECOND_URL);
});
