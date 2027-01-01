import { isInViewport } from "@/subscription-feed/dom/animations";
import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { isThumbnailPictureChanged } from "@/subscription-feed/utils/thumbnail-change";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

import { applyWithDissolve } from "./dissolve";
import { applyItemTexts, changingItemTextElements, isShortsTile } from "./text-fields";
import { crossfadeThumbnail, isTileHovered } from "./thumbnail";
import { healedThumbnailUrl } from "./thumbnail-heal";
import { findThumbnailImg } from "./thumbnail-locate";

// A shorts shelf tile renders through a component that never re-reads the grid model, so writing the
// model leaves the visible title, view count and picture on their old values. The metadata diff cannot
// see that: it compares the freshly fetched values against the stored snapshot, which the model write
// already advanced, so it finds no change and the tile stays stale for as long as it is on the page.
//
// Reconciling against what the tile actually displays closes the gap. Whatever the shelf shows is
// compared with the fresh values every poll and patched in place, so a short heals itself no matter how
// its model and snapshot drifted apart. Hovered tiles are skipped so an open preview is left alone.

type ReconcileShortsTileParams = Prettify<{
  elItem: HTMLElement;
  fresh: Prettify<VideoSnapshot>;
}>;

async function reconcileShortsTile({ elItem, fresh }: ReconcileShortsTileParams) {
  const textElements = changingItemTextElements({
    elItem,
    fresh
  });

  const elImg = findThumbnailImg(elItem);
  const freshUrl = healedThumbnailUrl(fresh.thumbnailUrl);
  const isPictureStale =
    !!elImg &&
    isThumbnailPictureChanged({
      previous: {
        thumbnailUrl: elImg.getAttribute("src") ?? ""
      },
      fresh: {
        thumbnailUrl: freshUrl,
        status: fresh.status
      }
    });
  if (textElements.length > 0) {
    applyWithDissolve({
      // Off-screen tiles still get the corrected text, just without animating something nobody looks at.
      elements: isInViewport(elItem) ? textElements : [],
      apply() {
        applyItemTexts({
          elItem,
          fresh
        });
      }
    });
  }

  if (isPictureStale) {
    await crossfadeThumbnail({
      elImg,
      src: freshUrl,
      isStillShown: () => videoIdFromElement(elItem) === fresh.videoId
    });
  }
}

export function reconcileShortsMetadata(freshSnapshots: Prettify<VideoSnapshot>[]) {
  const freshByVideoId = new Map(freshSnapshots.map(fresh => [fresh.videoId, fresh]));
  for (const elItem of document.querySelectorAll<HTMLElement>(RICH_ITEM_SELECTOR)) {
    const isReconcilable = isShortsTile(elItem) && !isTileHovered(elItem);
    const fresh = isReconcilable ? freshByVideoId.get(videoIdFromElement(elItem) ?? "") : undefined;
    if (!fresh) {
      continue;
    }

    reconcileShortsTile({
      elItem,
      fresh
    }).catch(() => {});
  }
}
