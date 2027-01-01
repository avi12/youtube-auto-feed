import { isInViewport, nextFrame } from "@/subscription-feed/dom/animations";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { flushPolymerRender } from "@/subscription-feed/utils/polymer";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

import { SURVIVOR_GLIDE_CURVE, SURVIVOR_SHIFT_MS } from "./mirror-constants";

const MIN_GLIDE_PX = 1;
const GLIDE_PROPERTY = "translate";

type PinAtOffsetParams = Prettify<{
  elGlider: HTMLElement;
  deltaX: number;
  deltaY: number;
}>;

// Stands an element that a reflow just moved back where it stood before, so it can glide to its new
// place. Returns whether it moved at all.
export function pinAtOffset({ elGlider, deltaX, deltaY }: PinAtOffsetParams) {
  const isMoved = Math.abs(deltaX) >= MIN_GLIDE_PX || Math.abs(deltaY) >= MIN_GLIDE_PX;
  if (isMoved) {
    elGlider.style.transition = "none";
    elGlider.style.translate = `${deltaX}px ${deltaY}px`;
  }

  return isMoved;
}

type ClearTransitionParams = Prettify<{
  elGlider: HTMLElement;
  glide: symbol;
}>;

// Read through the document: YouTube's Web Animations polyfill replaces Element.getAnimations (and the
// Animation globals), which then never report a CSS transition. A hover fade inside the element is not its own.
function ownGlides(elGlider: Element) {
  return document.getAnimations().filter(animation => {
    const { effect } = animation;
    const target = effect && "target" in effect ? effect.target : null;
    return target === elGlider && "transitionProperty" in animation && animation.transitionProperty === GLIDE_PROPERTY;
  });
}

export function isInGlide(elGlider: HTMLElement) {
  return elGlider.style.translate !== "" || ownGlides(elGlider).length > 0;
}

// Settles to whether the glide reached its end; a newer pin cancels it.
export async function waitForGlide(elGlider: Element) {
  const glides = ownGlides(elGlider);
  return Promise.all(glides.map(glide => glide.finished)).then(
    () => true,
    () => false
  );
}

const latestGlides = new WeakMap<HTMLElement, symbol>();

// Cleared even when the glide is cut short (a closed menu hides mid-glide): the element is left clean at
// rest, unless a newer pin or glide has taken it over.
async function clearTransitionOnceGlided({ elGlider, glide }: ClearTransitionParams) {
  await waitForGlide(elGlider);
  const isLatestGlide = latestGlides.get(elGlider) === glide && elGlider.style.translate === "";
  if (isLatestGlide) {
    elGlider.style.transition = "";
  }
}

export function glideToRest(elGlider: HTMLElement) {
  const glide = Symbol(GLIDE_PROPERTY);
  latestGlides.set(elGlider, glide);
  elGlider.style.transition = `${GLIDE_PROPERTY} ${SURVIVOR_GLIDE_CURVE}`;
  elGlider.style.translate = "";
  clearTransitionOnceGlided({
    elGlider,
    glide
  }).catch(() => {});
}

// Lets go of the tiles still held at their old slot; one already gliding is left to it.
export function releaseSurvivors(elGliders: HTMLElement[]) {
  for (const elGlider of elGliders) {
    if (elGlider.style.translate !== "") {
      glideToRest(elGlider);
    }
  }
}

type TilePosition = Prettify<{
  left: number;
  top: number;
}>;

type PositionInParams = Prettify<{
  elItem: HTMLElement;
  elOrigin?: HTMLElement;
}>;

export function positionIn({ elItem, elOrigin }: PositionInParams) {
  const itemRect = elItem.getBoundingClientRect();
  const originRect = elOrigin?.getBoundingClientRect();
  return {
    left: itemRect.left - (originRect?.left ?? 0),
    top: itemRect.top - (originRect?.top ?? 0)
  };
}

type RecordPositionsParams = Prettify<{
  elItems: HTMLElement[];
  elOrigin?: HTMLElement;
}>;

// Where each video stands, in the viewport or relative to the origin element.
export function recordPositions({ elItems, elOrigin }: RecordPositionsParams) {
  const positions = new Map<string, TilePosition>();
  for (const elItem of elItems) {
    const videoId = videoIdFromElement(elItem);
    if (videoId) {
      positions.set(
        videoId,
        positionIn({
          elItem,
          elOrigin
        })
      );
    }
  }
  return positions;
}

type PinAtPositionParams = Prettify<PositionInParams & { before: TilePosition }>;

// Measured with any earlier glide cleared, so the offset is from the tile's resting place. Returns whether
// the tile moved.
export function pinAtPosition({ elItem, elOrigin, before }: PinAtPositionParams) {
  elItem.style.transition = "none";
  elItem.style.translate = "";
  const after = positionIn({
    elItem,
    elOrigin
  });
  const isPinned = pinAtOffset({
    elGlider: elItem,
    deltaX: before.left - after.left,
    deltaY: before.top - after.top
  });
  if (!isPinned) {
    elItem.style.transition = "";
  }

  return isPinned;
}

type PinSurvivorsParams = Prettify<{
  elItems: HTMLElement[];
  elOrigin?: HTMLElement;
  beforePositions: Map<string, TilePosition>;
}>;

// Every moved survivor slides from its old slot to its new one (Google-Meet reflow), including tiles that
// wrap to another row - they glide diagonally rather than snapping or fading. Returns those to release.
export function pinSurvivors({ elItems, elOrigin, beforePositions }: PinSurvivorsParams) {
  return elItems.filter(elItem => {
    const before = beforePositions.get(videoIdFromElement(elItem) ?? "");
    return (
      !!before &&
      pinAtPosition({
        elItem,
        elOrigin,
        before
      })
    );
  });
}

// Raises each new tile above the pinned survivors it overlaps at the start of the glide.
export function enterTiles(elItems: HTMLElement[]) {
  for (const elItem of elItems) {
    elItem.style.opacity = "";

    if (!isInViewport(elItem)) {
      continue;
    }

    elItem.style.zIndex = "1";
    elItem.classList.add("ytaf-new");
    elItem.addEventListener(
      "animationend",
      () => {
        elItem.classList.remove("ytaf-new");
        elItem.style.zIndex = "";
      },
      { once: true }
    );
  }
}

type WriteInFrameParams = Prettify<{
  elTarget: PolymerElement;
  contents: Prettify<InnerTubeRichGridItem>[];
  /** Asked right before the write: whether the page still shows what the contents were composed from */
  isWriteWanted: () => boolean;
  onWritten?: () => void;
}>;

// Settles to whether it wrote, in the microtask after the write, before the browser paints the rebound
// layout. Pinning there rather than in the frame's own task is what establishes the transition baseline on
// Firefox.
export async function writeInFrame({ elTarget, contents, isWriteWanted, onWritten }: WriteInFrameParams) {
  await nextFrame();

  if (!isWriteWanted()) {
    return false;
  }

  elTarget.set("data.contents", contents);
  flushPolymerRender();
  onWritten?.();
  return true;
}

// Timed by the clock, since a fast display runs through a glide's worth of frames before the glide is over.
export async function waitGlideFrames(bufferFrames: number) {
  const glideEndTime = performance.now() + SURVIVOR_SHIFT_MS;
  while (performance.now() < glideEndTime) {
    await nextFrame();
  }
  for (let iFrame = 0; iFrame < bufferFrames; iFrame++) {
    await nextFrame();
  }
}
