import { isInViewport, nextFrame } from "@/subscription-feed/dom/animations";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { clearReflowImageCovers, coverNewlyInsertedTiles, preCoverReflowImages } from "./mirror-cover";
import { clearRemovalGhosts, createRemovalGhosts, dissolveRemovalGhosts } from "./mirror-ghosts";
import {
  enterTiles,
  pinSurvivors,
  recordPositions,
  releaseSurvivors,
  waitGlideFrames,
  writeInFrame
} from "./mirror-glide";
import {
  awaitImagesReady,
  observeAndCoverBlankImages,
  repaintAndCoverBlankImages,
  repaintInsertedThumbnails
} from "./mirror-images";
import { type MenuPin, pinOpenMenuToItsVideo, releaseOpenMenu } from "./mirror-open-menu";
import { awaitInsertedTiles, findRemovedViewportTiles, gridTilesShowing, reflowZoneTiles } from "./mirror-tiles";

const GLIDE_FRAME_BUFFER = 3;

type SetContentsParams = Prettify<{
  elGrid: PolymerElement;
  newContents: Prettify<InnerTubeRichGridItem>[];
  newlyInsertedIds: Set<string>;
  isWriteWanted: () => boolean;
  signal: AbortSignal;
}>;

export async function setContentsWithFlip({
  elGrid,
  newContents,
  newlyInsertedIds,
  isWriteWanted,
  signal
}: SetContentsParams) {
  // Kept by tile, since a rebind can hand a hidden one to another video.
  const elHiddenTiles = new Set<HTMLElement>();
  function hideInsertedTiles() {
    for (const elItem of gridTilesShowing(newlyInsertedIds).filter(isInViewport)) {
      elItem.style.opacity = "0";
      elHiddenTiles.add(elItem);
    }
  }

  const removalGhosts = createRemovalGhosts(findRemovedViewportTiles(newContents));
  const imageCoverObserver = observeAndCoverBlankImages(elGrid);
  let elGliders: HTMLElement[] = [];
  let menuPin: MenuPin | null = null;
  function releasePinned() {
    releaseSurvivors(elGliders);
    releaseOpenMenu(menuPin).catch(() => {});
  }

  try {
    await nextFrame();
    await awaitImagesReady({
      imageUrls: preCoverReflowImages({
        newContents,
        newlyInsertedIds
      }),
      signal
    });
    const beforePositions = recordPositions({ elItems: reflowZoneTiles() });

    const isWritten = await writeInFrame({
      elTarget: elGrid,
      contents: newContents,
      isWriteWanted,
      onWritten() {
        hideInsertedTiles();
        repaintAndCoverBlankImages();
      }
    });
    if (!isWritten) {
      return;
    }

    repaintInsertedThumbnails({
      newlyInsertedIds,
      signal
    }).catch(() => {});
    await awaitInsertedTiles({
      newlyInsertedIds,
      onFrame: hideInsertedTiles
    });

    // Pin only after Polymer has stamped the new tiles: on Firefox the grid reflows asynchronously, so
    // pinning inside the write frame measured a not-yet-shifted layout (delta 0 = no glide). The extra
    // frame lets the pinned offset paint before the release transition starts.
    elGliders = pinSurvivors({
      elItems: reflowZoneTiles(),
      beforePositions
    });
    menuPin = pinOpenMenuToItsVideo();
    hideInsertedTiles();
    await nextFrame();

    releasePinned();
    dissolveRemovalGhosts(removalGhosts);
    repaintAndCoverBlankImages();
    coverNewlyInsertedTiles(newlyInsertedIds);
    enterTiles(gridTilesShowing(newlyInsertedIds));

    await waitGlideFrames(GLIDE_FRAME_BUFFER);
  } finally {
    releasePinned();
    imageCoverObserver?.disconnect();
    clearReflowImageCovers();
    clearRemovalGhosts(removalGhosts);

    for (const elItem of elHiddenTiles) {
      elItem.style.opacity = "";
    }
  }
}
