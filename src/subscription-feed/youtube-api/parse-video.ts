import type {
  ChannelVideoPlayerRenderer,
  InnerTubeRichItemContent,
  InnerTubeText,
  InnerTubeVideoRenderer,
  ShortsLockupViewModel
} from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { type VideoSnapshot, VideoStatus } from "@/subscription-feed/types/video";
import { videoRendererFromContent } from "@/subscription-feed/utils/video-id";

import { parseLockupViewModel } from "./parse-lockup";
import { statusFromRenderer, thumbnailUrlFromShortsLockup, viewCountFromRenderer } from "./renderer-fields";

const LOCKUP_ONLY_FIELDS = {
  metadataParts: [],
  isChannelLive: false,
  watchProgressPercent: null
};

function firstRunText(text: Prettify<InnerTubeText> | undefined) {
  return text?.runs?.[0]?.text ?? text?.simpleText ?? "";
}

export function parseRenderer(renderer: Prettify<InnerTubeVideoRenderer>) {
  const { videoId, title, thumbnail, publishedTimeText } = renderer;
  if (videoId === "") {
    return null;
  }

  return {
    ...LOCKUP_ONLY_FIELDS,
    videoId,
    title: firstRunText(title),
    thumbnailUrl: thumbnail.thumbnails.at(-1)?.url ?? "",
    status: statusFromRenderer(renderer),
    viewCountText: viewCountFromRenderer(renderer),
    publishedTimeText: publishedTimeText?.simpleText ?? "",
    rawRenderer: renderer
  } satisfies VideoSnapshot;
}

export function parseShortsLockupViewModel(shortsLockup: Prettify<ShortsLockupViewModel>) {
  const { onTap, overlayMetadata, accessibilityText = "" } = shortsLockup;
  const videoId = onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
  if (!videoId) {
    return null;
  }

  const { primaryText, secondaryText } = overlayMetadata ?? {};
  return {
    ...LOCKUP_ONLY_FIELDS,
    videoId,
    title: primaryText?.content ?? accessibilityText,
    thumbnailUrl: thumbnailUrlFromShortsLockup(shortsLockup),
    status: VideoStatus.Short,
    viewCountText: secondaryText?.content ?? "",
    publishedTimeText: "",
    rawRenderer: shortsLockup
  } satisfies VideoSnapshot;
}

// The one video a feed item holds, whichever renderer YouTube chose for it.
export function parseRichItemContent(content: Prettify<InnerTubeRichItemContent>) {
  const renderer = videoRendererFromContent(content);
  if (renderer) {
    return parseRenderer(renderer);
  }

  const { lockupViewModel, shortsLockupViewModel } = content;
  if (lockupViewModel) {
    return parseLockupViewModel(lockupViewModel);
  }

  return shortsLockupViewModel ? parseShortsLockupViewModel(shortsLockupViewModel) : null;
}

// The channel-page trailer/featured video: an inline player with its own title/views/date metadata.
export function parseChannelVideoPlayer(trailer: Prettify<ChannelVideoPlayerRenderer>) {
  const { videoId, title, viewCountText, publishedTimeText } = trailer;
  if (videoId === "") {
    return null;
  }

  return {
    ...LOCKUP_ONLY_FIELDS,
    videoId,
    title: firstRunText(title),
    thumbnailUrl: "",
    status: VideoStatus.Video,
    viewCountText: firstRunText(viewCountText),
    publishedTimeText: firstRunText(publishedTimeText),
    // The trailer patches its own text nodes in place and never goes through the renderer-rebuild
    // path, so rawRenderer only needs to be a valid renderer carrying the id and title.
    rawRenderer: {
      videoId,
      title: title ?? {},
      thumbnail: {
        thumbnails: []
      }
    }
  } satisfies VideoSnapshot;
}
