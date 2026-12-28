import { isThumbnailChanged, isThumbnailUrlRotated } from "@/subscription-feed/dom/rich-item";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { isLockupViewModel } from "@/subscription-feed/youtube-api/guards";

import { rebuildPolymerRenderer } from "./polymer-rebuild";
import { applyAnimatedLockupChanges } from "./targeted-lockup-animated";
import { applyStaticLockupChanges } from "./targeted-lockup-static";
import type { TargetedUpdateParams } from "./targeted-types";
import { changingLockupTextElements, collectLockupTextElements, isLockupMetadataShapeMatching } from "./text-fields";
import { crossfadeChangedThumbnail, findThumbnailImg } from "./thumbnail";
import { lockupWithWatchProgress } from "./watch-progress";

type ApplyTargetedLockupUpdateParams = Prettify<
  TargetedUpdateParams & {
    elLockup: HTMLElement;
  }
>;

export async function applyTargetedLockupUpdate({
  videoId,
  elItem,
  elLockup,
  previous,
  fresh
}: ApplyTargetedLockupUpdateParams) {
  const refs = collectLockupTextElements(elLockup);
  if (
    !isLockupMetadataShapeMatching({
      refs,
      fresh
    })
  ) {
    rebuildPolymerRenderer({
      videoId,
      elItem,
      rawRenderer: fresh.rawRenderer
    });
    return;
  }

  const textElements = changingLockupTextElements({
    refs,
    fresh
  });

  const { rawRenderer: freshRawRenderer, thumbnailUrl, watchProgressPercent } = fresh;
  const freshLockup = isLockupViewModel(freshRawRenderer)
    ? lockupWithWatchProgress({
        lockup: freshRawRenderer,
        percent: watchProgressPercent
      })
    : null;
  const newUrl = freshLockup?.contentImage?.thumbnailViewModel?.image?.sources?.at(-1)?.url ?? thumbnailUrl;
  const isThumbnailUrlDifferent = isThumbnailChanged({
    previousUrl: previous.thumbnailUrl,
    freshUrl: thumbnailUrl,
    freshStatus: fresh.status
  });
  const isThumbnailQueryRotated = isThumbnailUrlRotated({
    previousUrl: previous.thumbnailUrl,
    freshUrl: thumbnailUrl,
    freshStatus: fresh.status
  });
  const elImg = isThumbnailUrlDifferent || isThumbnailQueryRotated ? findThumbnailImg(elLockup) : null;
  // Thumbnail changed but <img> not found - rebuild the whole renderer.
  const isThumbnailReachable = !isThumbnailUrlDifferent || !!elImg;
  if (!isThumbnailReachable) {
    rebuildPolymerRenderer({
      videoId,
      elItem,
      rawRenderer: freshRawRenderer
    });
    return;
  }

  // Hovered tiles never reach this point - the callers defer the whole update until unhover.
  const isThumbnailSwapping =
    !!elImg &&
    (await crossfadeChangedThumbnail({
      elImg,
      previousUrl: previous.thumbnailUrl,
      freshUrl: newUrl,
      isSamePathRotation: isThumbnailQueryRotated
    }));

  const isWatchProgressChanged = previous.watchProgressPercent !== watchProgressPercent;
  const isAnimatable = textElements.length > 0 || isThumbnailSwapping;
  if (!isAnimatable) {
    applyStaticLockupChanges({
      videoId,
      elItem,
      freshRawRenderer,
      freshLockup,
      isWatchProgressChanged
    });
    return;
  }

  applyAnimatedLockupChanges({
    videoId,
    elItem,
    freshRawRenderer,
    freshLockup,
    refs,
    fresh,
    textElements,
    isThumbnailSwapping,
    isWatchProgressChanged
  });
}
