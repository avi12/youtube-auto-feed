import { z } from "@/shared/zod";
import { isVideoRenderer } from "@/subscription-feed/youtube-api/guards";
import { richItemContentSchema } from "@/subscription-feed/youtube-api/schemas";

import { elementData } from "./element-data";

const nonEmptyStringOrNullSchema = z.string().min(1).nullable().catch(null);

interface LockupIdentity {
  contentId?: string;
  videoId?: string;
}

const dataSchema = z.looseObject({
  content: richItemContentSchema.optional().catch(undefined)
});

export function videoIdFromData(data: unknown) {
  if (isVideoRenderer(data)) {
    return data.videoId || null;
  }

  const dataParsed = dataSchema.safeParse(data);
  const content = dataParsed.success ? dataParsed.data.content : undefined;
  if (!content) {
    return null;
  }

  if (content.videoRenderer) {
    return content.videoRenderer.videoId || null;
  }

  if (content.gridVideoRenderer) {
    return content.gridVideoRenderer.videoId || null;
  }

  const innerVideoRenderer = content.richGridMediaRenderer?.content?.videoRenderer;
  if (innerVideoRenderer) {
    return innerVideoRenderer.videoId || null;
  }

  if (content.lockupViewModel) {
    return videoIdFromLockup(content.lockupViewModel);
  }

  return content.shortsLockupViewModel?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId || null;
}

// The video a tile shows right now.
export function videoIdFromElement(element: Element) {
  return videoIdFromData(elementData(element));
}

// Some lockup renderers expose videoId directly rather than contentId; either is the id, and this is
// the one place that rule lives.
export function videoIdFromLockup({ contentId, videoId }: LockupIdentity) {
  return contentId || nonEmptyStringOrNull(videoId);
}

function nonEmptyStringOrNull(value: unknown) {
  return nonEmptyStringOrNullSchema.parse(value);
}

export const WATCH_VIDEO_ID_PARAM = "v";
const PLAYLIST_PARAM = "list";

// A link to a video, not to a playlist or mix that starts on one.
export function videoIdFromWatchHref(href: string | undefined) {
  if (!href) {
    return null;
  }

  const { searchParams } = new URL(href, location.origin);
  return searchParams.has(PLAYLIST_PARAM) ? null : searchParams.get(WATCH_VIDEO_ID_PARAM);
}
