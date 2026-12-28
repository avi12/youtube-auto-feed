import { contentFromTile } from "@/subscription-feed/dom/rich-item";
import { CHANNEL_TRAILER_SELECTOR, LOCKUP_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { SnapshotPair } from "@/subscription-feed/types/video";
import { isThumbnailPictureChanged, isThumbnailUrlChanged } from "@/subscription-feed/utils/thumbnail-change";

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
    mutateModel: (isContentImagePreserved: boolean) => void;
    repaint: () => void;
  }
>;

// Changes a lockup where it stands: its text pulses, its thumbnail crossfades, and the model behind it
// follows without a repaint. Only YouTube paints the watch-progress bar, so a change to that asks for one.
export async function patchLockup({ elImg, refs, previous, fresh, mutateModel, repaint }: PatchLockupParams) {
  const textElements = changingLockupTextElements({
    refs,
    fresh
  });
  const isThumbnailSwapped =
    !!elImg &&
    (await crossfadeChangedThumbnail({
      elImg,
      previous,
      fresh
    }));
  applyWithDissolve({
    elements: textElements,
    apply() {
      applyLockupTextChanges({
        refs,
        fresh
      });
      mutateModel(!isThumbnailSwapped);
    }
  });

  if (previous.watchProgressPercent !== fresh.watchProgressPercent) {
    repaint();
  }
}

// Every tile that is not a lockup: shorts and the legacy renderers.
async function patchItem({ elItem, elImg, previous, fresh }: Prettify<TileUpdate & Pick<PatchLockupParams, "elImg">>) {
  const textElements = changingItemTextElements({
    elItem,
    fresh
  });
  const isThumbnailSwapped =
    !!elImg &&
    (await crossfadeChangedThumbnail({
      elImg,
      previous,
      fresh
    }));
  const isTileChanged = textElements.length > 0 || isThumbnailSwapped;
  if (!isTileChanged) {
    return;
  }

  applyWithDissolve({
    elements: textElements,
    apply() {
      applyItemTexts({
        elItem,
        fresh
      });
      syncModelCopies({
        fresh,
        isContentImagePreserveForced: !isThumbnailSwapped
      });
    }
  });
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
