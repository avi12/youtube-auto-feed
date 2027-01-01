import { isInViewport, nextFrame } from "@/subscription-feed/dom/animations";
import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import { isAnimationsEnabled } from "@/subscription-feed/settings-state";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";
import { isRichShelfData } from "@/subscription-feed/youtube-api/guards";

import { isSameContents, videoIdsIn } from "./mirror-band";
import { SURVIVOR_GLIDE_CURVE } from "./mirror-constants";
import { clearRemovalGhosts, createRemovalGhosts, dissolveRemovalGhosts } from "./mirror-ghosts";
import {
  enterTiles,
  glideToRest,
  pinAtOffset,
  pinSurvivors,
  recordPositions,
  releaseSurvivors,
  waitGlideFrames,
  writeInFrame
} from "./mirror-glide";
import { alignOpenMenuToItsVideo, type MenuPin, pinOpenMenuToItsVideo, releaseOpenMenu } from "./mirror-open-menu";

// Animated write inside a rich shelf: videos leave, and videos YouTube Semi-Subscribe lists join. A
// joining tile scales into its slot like a Latest-band entrance.
//
// An expanded shelf reflows like the Latest band - survivors
// glide to their new slots, wrapping rows. A collapsed shelf shows one row and hides the overflow with
// display:none, so a removed visible tile leaves a gap: the survivors slide left to fill it and the
// first previously-hidden tile slides one column behind them into the freed last slot, staying a column
// ahead of the nearest survivor so the wide tiles never pile up. That tile's last slot sits at the
// shelf's right edge, so it briefly overhangs it while sliding in; its opacity rides an ease-in-out so
// the leading edge fades up into the slot as it arrives (no empty gap) while the bit still overhanging
// the edge stays faint (no off-screen fly-in).
//
// The shelf's Polymer dom-repeat rebinds nodes in place rather than moving them, and does so
// synchronously on flush. So the FLIP is keyed by the video each node now shows (not by node identity)
// and the survivors must be inverted in the same task as the write, before the browser paints the
// rebound layout. Positions are relative to the shelf's own contents box so a concurrent grid reflow
// moving the whole shelf does not leak into the per-tile deltas.

const PROMOTION_POLL_FRAMES = 8;
const GLIDE_FRAME_BUFFER = 4;

function shelfItems(elShelf: HTMLElement) {
  return [...elShelf.querySelectorAll<HTMLElement>(RICH_ITEM_SELECTOR)];
}

function visibleShelfItems(elShelf: HTMLElement) {
  return shelfItems(elShelf).filter(elItem => elItem.offsetWidth > 0);
}

function hiddenShelfItems(elShelf: HTMLElement) {
  return shelfItems(elShelf).filter(elItem => elItem.offsetWidth === 0);
}

function columnSpacing(columnLefts: number[]) {
  const lefts = columnLefts.toSorted((left, right) => left - right);
  for (const [i, left] of lefts.entries()) {
    const previousLeft = lefts[i - 1];
    if (previousLeft !== undefined && left - previousLeft > 1) {
      return left - previousLeft;
    }
  }
  return 0;
}

type WriteShelfParams = Prettify<{
  elShelf: PolymerElement;
  currentContents: Prettify<InnerTubeRichGridItem>[];
  contents: Prettify<InnerTubeRichGridItem>[];
  signal: AbortSignal;
}>;

export async function writeShelf({ elShelf, currentContents, contents, signal }: WriteShelfParams) {
  const currentVideoIds = videoIdsIn(currentContents);
  const videoIds = videoIdsIn(contents);
  const removedVideoIds = new Set([...currentVideoIds].filter(videoId => !videoIds.has(videoId)));
  const insertedVideoIds = new Set([...videoIds].filter(videoId => !currentVideoIds.has(videoId)));
  if (removedVideoIds.size === 0 && insertedVideoIds.size === 0) {
    return;
  }

  function visibleItemsShowing(shownVideoIds: Set<string>) {
    return visibleShelfItems(elShelf).filter(elItem => shownVideoIds.has(videoIdFromElement(elItem) ?? ""));
  }

  // Only animate what the user can see. A removal tucked in a collapsed shelf's hidden rows, or an
  // insertion into a shelf scrolled out of the viewport, has nothing to show - apply it instantly.
  const elContents = elShelf.querySelector<HTMLElement>("#contents");
  const elRemovedTiles = visibleItemsShowing(removedVideoIds);
  const isWriteVisible =
    !!elContents && (elRemovedTiles.length > 0 || (insertedVideoIds.size > 0 && isInViewport(elContents)));
  const isInstant = !isWriteVisible || !isAnimationsEnabled();
  if (isInstant) {
    elShelf.set("data.contents", contents);
    alignOpenMenuToItsVideo();
    return;
  }

  // A grid write or YouTube itself can hand the shelf element other contents before the frame of the write.
  const composedFrom = [...currentContents];
  function isWriteWanted() {
    return (
      !signal.aborted &&
      isRichShelfData(elShelf.data) &&
      isSameContents({
        contents: elShelf.data.contents ?? [],
        otherContents: composedFrom
      })
    );
  }

  const beforePositions = recordPositions({
    elItems: visibleShelfItems(elShelf),
    elOrigin: elContents
  });
  // Pre-hide the overflow so the tile promoted into view starts invisible and does not flash.
  const elHiddenTiles = hiddenShelfItems(elShelf);
  for (const elItem of elHiddenTiles) {
    elItem.style.opacity = "0";
  }

  const ghosts = createRemovalGhosts(elRemovedTiles);
  let elGliders: HTMLElement[] = [];
  let menuPin: MenuPin | null = null;
  function releasePinned() {
    releaseSurvivors(elGliders);
    releaseOpenMenu(menuPin).catch(() => {});
  }

  try {
    const isWritten = await writeInFrame({
      elTarget: elShelf,
      contents,
      isWriteWanted
    });
    if (!isWritten) {
      return;
    }

    elGliders = pinSurvivors({
      elItems: visibleShelfItems(elShelf),
      elOrigin: elContents,
      beforePositions
    });
    enterTiles(visibleItemsShowing(insertedVideoIds));
    menuPin = pinOpenMenuToItsVideo();

    await nextFrame();

    releasePinned();
    dissolveRemovalGhosts(ghosts);
    await glideNewlyVisible({
      elShelf,
      knownVideoIds: new Set([...beforePositions.keys(), ...insertedVideoIds]),
      slideInDistance: columnSpacing([...beforePositions.values()].map(position => position.left))
    });
    await waitGlideFrames(GLIDE_FRAME_BUFFER);
  } finally {
    releasePinned();
    clearRemovalGhosts(ghosts);

    for (const elItem of elHiddenTiles) {
      elItem.style.opacity = "";
    }
  }
}

type GlideNewlyVisibleParams = Prettify<{
  elShelf: HTMLElement;
  knownVideoIds: Set<string>;
  slideInDistance: number;
}>;

async function glideNewlyVisible({ elShelf, knownVideoIds, slideInDistance }: GlideNewlyVisibleParams) {
  for (let iFrame = 0; iFrame < PROMOTION_POLL_FRAMES; iFrame++) {
    const elPromoted = visibleShelfItems(elShelf).filter(elItem => {
      const videoId = videoIdFromElement(elItem);
      return !!videoId && !knownVideoIds.has(videoId);
    });
    for (const elItem of elPromoted) {
      const distance = slideInDistance || elItem.getBoundingClientRect().width;
      const isRtl = getComputedStyle(elItem).direction === "rtl";
      pinAtOffset({
        elGlider: elItem,
        deltaX: isRtl ? -distance : distance,
        deltaY: 0
      });
      elItem.style.opacity = "0";
    }

    await nextFrame();

    for (const elItem of elPromoted) {
      glideToRest(elItem);
      elItem.style.transition += `, opacity ${SURVIVOR_GLIDE_CURVE}`;
      elItem.style.opacity = "";
    }

    if (elPromoted.length > 0) {
      return;
    }
  }
}
