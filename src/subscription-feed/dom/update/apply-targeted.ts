import { contentFromTile } from "@/subscription-feed/dom/rich-item";
import { CHANNEL_TRAILER_SELECTOR, LOCKUP_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { SnapshotPair, VideoSnapshot } from "@/subscription-feed/types/video";
import { isThumbnailPictureChanged, isThumbnailUrlChanged } from "@/subscription-feed/utils/thumbnail-change";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

import { applyWithDissolve } from "./dissolve";
import {
  applyItemTexts,
  applyLockupTextChanges,
  changingItemTextElements,
  changingLockupTextElements,
  collectLockupTextElements,
  isLockupMetadataShapeMatching
} from "./text-fields";
import { crossfadeChangedThumbnail, isTileHovered } from "./thumbnail";
import { findThumbnailImg } from "./thumbnail-locate";
import { mutateLockupModel, rebuildTile, repaintTileLockup, syncModelCopies } from "./tile-model";

export interface TileUpdate extends SnapshotPair {
  elItem: HTMLElement;
}

// A hovered tile's thumbnail swap is held off so the hover preview is not disrupted. Callers defer
// the whole update (instead of applying without the swap), keeping the previous snapshot so the next
// poll retries and the swap crossfades in once the pointer leaves.
export function isSwapHeldOffByHover(update: Prettify<TileUpdate>) {
  return isThumbnailUrlChanged(update) && isTileHovered(update.elItem);
}

type PatchLockupParams = Prettify<
  SnapshotPair & {
    elImg: HTMLImageElement | null;
    refs: ReturnType<typeof collectLockupTextElements>;
    isStillShown: () => boolean;
    mutateModel: (isContentImagePreserved: boolean) => void;
    repaint: () => void;
  }
>;

// Changes a lockup where it stands: its text pulses, its thumbnail crossfades, and the model behind it
// follows without a repaint. Only YouTube paints the watch-progress bar, so a change to that asks for one,
// after the crossfade: a repaint paints the fresh picture at once.
//
// Text and model are written before anything is waited for, so updates land in the order they were made.
// Only painting is left for after the picture has loaded, and it checks the tile again.
export async function patchLockup({
  elImg,
  refs,
  previous,
  fresh,
  isStillShown,
  mutateModel,
  repaint
}: PatchLockupParams) {
  applyWithDissolve({
    elements: changingLockupTextElements({
      refs,
      fresh
    }),
    apply() {
      applyLockupTextChanges({
        refs,
        fresh
      });
      mutateModel(elImg === null);
    }
  });

  if (elImg) {
    await crossfadeChangedThumbnail({
      elImg,
      previous,
      fresh,
      isStillShown
    });
  }

  const isRepaintNeeded = previous.watchProgressPercent !== fresh.watchProgressPercent && isStillShown();
  if (isRepaintNeeded) {
    repaint();
  }
}

const latestFreshByTile = new WeakMap<HTMLElement, VideoSnapshot>();

function isShowingVideo({ elItem, fresh }: Pick<TileUpdate, "elItem" | "fresh">) {
  return videoIdFromElement(elItem) === fresh.videoId;
}

// Every tile that is not a lockup: shorts and the legacy renderers. Writing a legacy renderer's model
// repaints it, so the model keeps the old picture until the fresh one has been crossfaded in.
async function patchItem({ elItem, elImg, previous, fresh }: Prettify<TileUpdate & Pick<PatchLockupParams, "elImg">>) {
  latestFreshByTile.set(elItem, fresh);
  const textElements = changingItemTextElements({
    elItem,
    fresh
  });
  if (textElements.length > 0) {
    applyWithDissolve({
      elements: textElements,
      apply() {
        applyItemTexts({
          elItem,
          fresh
        });
        syncModelCopies({
          fresh,
          isContentImagePreserveForced: true
        });
      }
    });
  }

  const isThumbnailSwapped =
    !!elImg &&
    (await crossfadeChangedThumbnail({
      elImg,
      previous,
      fresh,
      isStillShown: () =>
        isShowingVideo({
          elItem,
          fresh
        })
    }));
  // A video that moved to another tile meanwhile is painted there from the model, which then needs the fresh
  // picture. A later update may have changed the text since, so the model takes its values, not these.
  const isTileReused =
    !!elImg &&
    !isShowingVideo({
      elItem,
      fresh
    });
  const latestFresh = latestFreshByTile.get(elItem);
  const isModelPictureDue = (isThumbnailSwapped || isTileReused) && latestFresh?.thumbnailUrl === fresh.thumbnailUrl;
  if (isModelPictureDue) {
    syncModelCopies({
      fresh: latestFresh,
      isContentImagePreserveForced: false
    });
  }
}

// Patches the text nodes and the <img> of a tile, whatever its renderer, to avoid thumbnail flicker and
// reflow, and brings the model in line. Falls back to a rebuild when the tile's layout cannot be patched.
// Hovered tiles never reach this point - the callers defer the whole update until unhover.
async function applyTargetedUpdate(update: Prettify<TileUpdate>) {
  const { elItem, fresh } = update;
  const elLockup = contentFromTile(elItem)?.lockupViewModel ? elItem.querySelector<HTMLElement>(LOCKUP_SELECTOR) : null;
  const refs = elLockup && collectLockupTextElements(elLockup);
  const elImg = isThumbnailUrlChanged(update) ? findThumbnailImg(elItem) : null;
  const isLayoutChanged =
    refs !== null &&
    !isLockupMetadataShapeMatching({
      refs,
      fresh
    });
  const isRebuildNeeded = isLayoutChanged || (!elImg && isThumbnailPictureChanged(update));
  if (isRebuildNeeded) {
    rebuildTile({
      elItem,
      fresh
    });
    return;
  }

  if (!refs) {
    await patchItem({
      ...update,
      elImg
    });
    return;
  }

  await patchLockup({
    ...update,
    elImg,
    refs,
    isStillShown: () => isShowingVideo(update),
    mutateModel(isContentImagePreserved) {
      mutateLockupModel({
        elItem,
        fresh,
        isContentImagePreserved
      });
    },
    repaint() {
      repaintTileLockup(elItem);
    }
  });
}

function applyUpdate({ elItem, fresh, previous }: Prettify<TileUpdate>) {
  // The channel trailer is not a grid tile: it has no `content` renderer, and Polymer dirty-checks its
  // data by reference, so set(path, value) never repaints it. Only its text is patched.
  if (elItem.matches(CHANNEL_TRAILER_SELECTOR)) {
    applyWithDissolve({
      elements: changingItemTextElements({
        elItem,
        fresh
      }),
      apply() {
        applyItemTexts({
          elItem,
          fresh
        });
      }
    });
    return;
  }

  // Targeted patches can update metadata but can't change the renderer kind.
  const isRebuildNeeded = previous.status !== fresh.status || previous.isChannelLive !== fresh.isChannelLive;
  if (isRebuildNeeded) {
    rebuildTile({
      elItem,
      fresh,
      // Only the channel-live flag changed - thumbnail bytes are the same, preserve them.
      isContentImagePreserveForced: previous.status === fresh.status
    });
    return;
  }

  applyTargetedUpdate({
    elItem,
    previous,
    fresh
  }).catch(() => {});
}

// Returns whether the update was applied.
export function applyUpdateUnlessHovered(update: Prettify<TileUpdate>) {
  if (isSwapHeldOffByHover(update)) {
    return false;
  }

  applyUpdate(update);
  return true;
}
