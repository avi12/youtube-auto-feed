import type { LockupThumbnailOverlay, LockupViewModel } from "@/subscription-feed/types/innertube-lockup";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { elementData, writeElementData } from "@/subscription-feed/utils/element-data";
import { isLockupViewModel, isRichItemData } from "@/subscription-feed/youtube-api/guards";

// The red watch-progress bar is only ever painted by YouTube, from the lockup's own data. YouTube reuses
// a tile's elements for the next video when the grid shifts and clears only what it painted itself, so a
// bar added to the DOM by hand would stay behind and show on a video that was never watched.

type LockupWithWatchProgressParams = Prettify<{
  lockup: Prettify<LockupViewModel>;
  percent: VideoSnapshot["watchProgressPercent"];
}>;

export function lockupWithWatchProgress({ lockup, percent }: LockupWithWatchProgressParams) {
  const thumbnail = lockup.contentImage?.thumbnailViewModel;
  if (percent === null || !thumbnail) {
    return lockup;
  }

  const progressBar = {
    thumbnailOverlayProgressBarViewModel: {
      startPercent: percent
    }
  };
  const overlays: LockupThumbnailOverlay[] = thumbnail.overlays ?? [];
  const isBottomOverlayPresent = overlays.some(overlay => overlay.thumbnailBottomOverlayViewModel);
  const overlaysWithProgress = isBottomOverlayPresent
    ? overlays.map(overlay =>
        overlay.thumbnailBottomOverlayViewModel
          ? {
              ...overlay,
              thumbnailBottomOverlayViewModel: {
                ...overlay.thumbnailBottomOverlayViewModel,
                progressBar
              }
            }
          : overlay
      )
    : [
        {
          thumbnailBottomOverlayViewModel: {
            progressBar
          }
        },
        ...overlays
      ];
  return {
    ...lockup,
    contentImage: {
      ...lockup.contentImage,
      thumbnailViewModel: {
        ...thumbnail,
        overlays: overlaysWithProgress
      }
    }
  };
}

// The model is mutated in place, which paints nothing; a new reference makes YouTube repaint what changed
// and keep the loaded <img>.
export function repaintTileLockup(elItem: HTMLElement) {
  const data = elementData(elItem);
  if (!isRichItemData(data)) {
    return false;
  }

  const { content } = data;
  const lockup = content?.lockupViewModel;
  if (!isLockupViewModel(lockup)) {
    return false;
  }

  writeElementData({
    element: elItem,
    data: {
      ...data,
      content: {
        ...content,
        lockupViewModel: {
          ...lockup
        }
      }
    }
  });
  return true;
}
