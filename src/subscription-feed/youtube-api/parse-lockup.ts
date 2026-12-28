import type { LockupThumbnailOverlay, LockupViewModel } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";
import { videoIdFromLockup } from "@/subscription-feed/utils/video-id";

import { statusFromLockup } from "./renderer-fields";

function watchProgressFromOverlays(overlays: Prettify<LockupThumbnailOverlay>[]) {
  for (const { thumbnailBottomOverlayViewModel } of overlays) {
    const progress = thumbnailBottomOverlayViewModel?.progressBar?.thumbnailOverlayProgressBarViewModel;
    if (typeof progress?.startPercent === "number") {
      return progress.startPercent;
    }
  }
  return null;
}

export function parseLockupViewModel(lockup: Prettify<LockupViewModel>) {
  const videoId = videoIdFromLockup(lockup);
  if (!videoId) {
    return null;
  }

  const { image, overlays = [] } = lockup.contentImage?.thumbnailViewModel ?? {};
  const metaViewModel = lockup.metadata?.lockupMetadataViewModel;
  const metadataParts = (metaViewModel?.metadata?.contentMetadataViewModel?.metadataRows ?? [])
    .flatMap(row => row.metadataParts ?? [])
    .map(({ text, accessibilityLabel }) => ({
      text: text?.content ?? "",
      accessibilityLabel: accessibilityLabel ?? ""
    }));
  return {
    videoId,
    title: metaViewModel?.title?.content ?? "",
    // Keep the query string: an edited thumbnail reuses the /vi/{id}/ path and only rotates sqp/rs.
    thumbnailUrl: image?.sources?.at(-1)?.url ?? "",
    status: statusFromLockup(lockup),
    viewCountText: "",
    publishedTimeText: "",
    metadataParts,
    isChannelLive: !!metaViewModel?.image?.decoratedAvatarViewModel?.liveData?.liveBadgeText,
    watchProgressPercent: watchProgressFromOverlays(overlays),
    rawRenderer: lockup
  } satisfies VideoSnapshot;
}
