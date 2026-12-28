import type { InnerTubeRichGridItem, InnerTubeRichItemContent } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { elementData } from "@/subscription-feed/utils/element-data";
import { videoIdFromData } from "@/subscription-feed/utils/video-id";
import { linkedChannels } from "@/subscription-feed/youtube-api/find-in-response";
import {
  isLockupViewModel,
  isRichItemData,
  isShortsLockupViewModel,
  isVideoRenderer
} from "@/subscription-feed/youtube-api/guards";
import { thumbnailUrlFromShortsLockup } from "@/subscription-feed/youtube-api/renderer-fields";

import { healedThumbnailUrl } from "./update/thumbnail-heal";

export function videoIdFromRichItem(
  contentItem: Prettify<InnerTubeRichGridItem> | Record<string, unknown> | undefined
) {
  return videoIdFromData(contentItem?.richItemRenderer);
}

// The live renderer behind a tile, not a parsed copy: callers mutate it in place.
export function contentFromTile(elItem: Element) {
  const data = elementData(elItem);
  return isRichItemData(data) ? data.content : undefined;
}

// YouTube Semi-Subscribe lists these and owns whether they stay listed, so they never go through the
// subscription prune.
export function isSemiSubscribedRichItem(item: Prettify<InnerTubeRichGridItem>) {
  return item.richItemRenderer?.yssSemiSubscribed === true;
}

// A tile links its uploader - and a collaborative (multi-channel) lockup links every collaborator -
// through channel browseEndpoints in its deeply nested, largely unmodelled view-model data. Returns all
// of them, so the prune can keep a collaboration while any one collaborator is still subscribed.
// Empty for shorts lockups, which carry no channel reference - the caller looks those up.
export function channelIdsFromRichItem(item: Prettify<InnerTubeRichGridItem>) {
  return [...linkedChannels(item.richItemRenderer?.content).keys()];
}

function channelImageFromContent(content: Prettify<InnerTubeRichItemContent> | undefined) {
  const lockupViewModel = content?.lockupViewModel;
  return isLockupViewModel(lockupViewModel) ? lockupViewModel.metadata?.lockupMetadataViewModel?.image : undefined;
}

export function isCollaborativeRichItem(item: Prettify<InnerTubeRichGridItem>) {
  const stackedChannelAvatars = channelImageFromContent(item.richItemRenderer?.content)?.avatarStackViewModel?.avatars;
  return (stackedChannelAvatars?.length ?? 0) > 1;
}

export function avatarUrlFromContent(content: Prettify<InnerTubeRichItemContent>) {
  const avatar = channelImageFromContent(content)?.decoratedAvatarViewModel?.avatar;
  return avatar?.avatarViewModel?.image?.sources?.at(-1)?.url ?? "";
}

// Answers with the healed URL, never the raw model one: every caller paints this or compares it with
// what is painted, and the healer has already redirected a dead picture on the tile itself.
export function thumbnailUrlFromContent(content: Prettify<InnerTubeRichItemContent>) {
  return healedThumbnailUrl(modelThumbnailUrl(content));
}

function modelThumbnailUrl(content: Prettify<InnerTubeRichItemContent>) {
  const { videoRenderer, lockupViewModel, shortsLockupViewModel } = content;
  if (isVideoRenderer(videoRenderer)) {
    return videoRenderer.thumbnail.thumbnails.at(-1)?.url ?? "";
  }

  if (isLockupViewModel(lockupViewModel)) {
    return lockupViewModel.contentImage?.thumbnailViewModel?.image?.sources?.at(-1)?.url ?? "";
  }

  if (isShortsLockupViewModel(shortsLockupViewModel)) {
    return thumbnailUrlFromShortsLockup(shortsLockupViewModel);
  }

  return "";
}

export function thumbnailUrlFromRichItem(item: Prettify<InnerTubeRichGridItem>) {
  const content = item.richItemRenderer?.content;
  return content ? thumbnailUrlFromContent(content) : "";
}

type FindRichItemIndexParams = Prettify<{
  contents: Prettify<InnerTubeRichGridItem>[];
  videoId: string;
}>;

export function findRichItemIndex({ contents, videoId }: FindRichItemIndexParams) {
  return contents.findIndex(item => videoIdFromRichItem(item) === videoId);
}
