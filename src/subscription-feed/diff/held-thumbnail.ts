import { healedThumbnailUrl } from "@/subscription-feed/dom/update/thumbnail-heal";
import type { SnapshotPair, VideoSnapshot } from "@/subscription-feed/types/video";
import { isThumbnailUrlChanged } from "@/subscription-feed/utils/thumbnail-change";
import { isThumbnailSwapDue } from "@/subscription-feed/utils/thumbnail-pace";
import { isLockupViewModel, isShortsLockupViewModel, isVideoRenderer } from "@/subscription-feed/youtube-api/guards";

type RawRenderer = VideoSnapshot["rawRenderer"];

interface RendererPair {
  previous: RawRenderer;
  fresh: RawRenderer;
}

function rendererWithPreviousPicture({ previous, fresh }: RendererPair) {
  const isLockupPair = isLockupViewModel(previous) && isLockupViewModel(fresh);
  if (isLockupPair) {
    return {
      ...fresh,
      contentImage: {
        ...fresh.contentImage,
        thumbnailViewModel: {
          ...fresh.contentImage?.thumbnailViewModel,
          image: previous.contentImage?.thumbnailViewModel?.image
        }
      }
    };
  }

  const isShortsPair = isShortsLockupViewModel(previous) && isShortsLockupViewModel(fresh);
  if (isShortsPair) {
    return {
      ...fresh,
      thumbnail: previous.thumbnail,
      thumbnailViewModel: previous.thumbnailViewModel
    };
  }

  const isVideoPair = isVideoRenderer(previous) && isVideoRenderer(fresh);
  if (isVideoPair) {
    return {
      ...fresh,
      thumbnail: previous.thumbnail
    };
  }

  return null;
}

// The fresh answer, still wearing the picture the video has now unless a new one is due. The renderer is held
// back too: whatever is written from it ends up on the tile. A video going live gets its new picture at once,
// and so does one without a working picture.
export function withHeldThumbnail({ previous, fresh }: SnapshotPair) {
  const isSwapDue = isThumbnailSwapDue(fresh.videoId);
  const isPictureUsable =
    previous.thumbnailUrl !== "" && healedThumbnailUrl(previous.thumbnailUrl) === previous.thumbnailUrl;
  const isHeld =
    !isSwapDue &&
    isPictureUsable &&
    previous.status === fresh.status &&
    isThumbnailUrlChanged({
      previous,
      fresh
    });
  const rawRenderer =
    isHeld &&
    rendererWithPreviousPicture({
      previous: previous.rawRenderer,
      fresh: fresh.rawRenderer
    });
  return rawRenderer
    ? {
        ...fresh,
        thumbnailUrl: previous.thumbnailUrl,
        rawRenderer
      }
    : fresh;
}
