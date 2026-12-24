import type { InnerTubeRichGridItem, InnerTubeRichItemContent } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { VideoStatus } from "@/subscription-feed/types/video";
import { elementData } from "@/subscription-feed/utils/element-data";
import { videoIdFromData } from "@/subscription-feed/utils/video-id";
import {
  isLockupViewModel,
  isRichItemData,
  isShortsLockupViewModel,
  isVideoRenderer,
  thumbnailUrlFromShortsLockup
} from "@/subscription-feed/youtube-api/guards";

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

const CHANNEL_BROWSE_ID = /"browseEndpoint":\{"browseId":"(UC[\w-]{22})"/g;

// A lockup links its uploader - and a collaborative (multi-channel) lockup links every collaborator -
// through channel browseEndpoints in its deeply nested, largely unmodelled view-model data. Returns all
// of them deduped, so the prune can keep a collaboration while any one collaborator is still subscribed.
// Empty for shorts lockups, which carry no channel reference - the caller resolves those via the watch page.
export function channelIdsFromRichItem(item: Prettify<InnerTubeRichGridItem>) {
  const { lockupViewModel } = item.richItemRenderer?.content ?? {};
  if (!isLockupViewModel(lockupViewModel)) {
    return [];
  }

  const channelIdMatches = JSON.stringify(lockupViewModel).matchAll(CHANNEL_BROWSE_ID);
  return [...new Set([...channelIdMatches].flatMap(([, channelId]) => channelId ?? []))];
}

export function isCollaborativeRichItem(item: Prettify<InnerTubeRichGridItem>) {
  const lockupViewModel = item.richItemRenderer?.content?.lockupViewModel;
  if (!isLockupViewModel(lockupViewModel)) {
    return false;
  }

  const stackedChannelAvatars = lockupViewModel.metadata?.lockupMetadataViewModel?.image?.avatarStackViewModel?.avatars;
  return (stackedChannelAvatars?.length ?? 0) > 1;
}

export function avatarUrlFromContent(content: Prettify<InnerTubeRichItemContent>) {
  const { lockupViewModel } = content;
  if (!isLockupViewModel(lockupViewModel)) {
    return "";
  }

  return (
    lockupViewModel.metadata?.lockupMetadataViewModel?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources?.at(
      -1
    )?.url ?? ""
  );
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

// A thumbnail's picture identity is its origin and path; the query is only a signed crop/size token
// (sqp/rs) that YouTube re-rotates every few minutes for an unchanged picture. A real edit changes the
// path instead (a new custom thumbnail bumps the hq720_custom_N filename). Comparing by this key keeps
// signature rotations from flashing a crossfade into the same picture; the byte-hash content watch is
// the backstop for a genuine same-path edit.
function thumbnailPictureKey(url: string) {
  return url.split("?")[0];
}

// Live and upcoming thumbnails are volatile - a live stream re-captures its preview frame and a
// countdown card gets redrawn, both under the same /vi/ path with only a fresh sqp. Those are tracked
// by full URL so every refresh repaints; a settled video stays on the path key so the periodic sqp
// re-sign of one unchanged picture does not churn a crossfade.
type IsThumbnailChangedParams = Prettify<{
  previousUrl: string;
  freshUrl: string;
  freshStatus: VideoStatus;
}>;

export function isThumbnailChanged({ previousUrl, freshUrl, freshStatus }: IsThumbnailChangedParams) {
  // A video always has a thumbnail; an empty fresh URL is a transient parse gap, not a real edit.
  // Treating it as a change would swap the tile to an empty src and blank it until the next poll healed
  // it, flickering it in and out.
  if (freshUrl === "") {
    return false;
  }

  const isVolatile = freshStatus === VideoStatus.Live || freshStatus === VideoStatus.Upcoming;
  if (isVolatile) {
    return previousUrl !== freshUrl;
  }

  return thumbnailPictureKey(previousUrl) !== thumbnailPictureKey(freshUrl);
}

// A settled video's thumbnail can also be re-served under the SAME path with a fresh signed query -
// that is how YouTube delivers a swapped picture (e.g. a rotated Test & Compare variant). The query
// alone cannot tell a re-sign of the same picture from a new one, so callers byte-compare before
// crossfading. Feed URLs are otherwise stable across polls, so a query change is a real signal.
export function isThumbnailUrlRotated({ previousUrl, freshUrl, freshStatus }: IsThumbnailChangedParams) {
  if (freshUrl === "" || previousUrl === "") {
    return false;
  }

  return (
    !isThumbnailChanged({
      previousUrl,
      freshUrl,
      freshStatus
    }) && previousUrl !== freshUrl
  );
}

export function thumbnailUrlFromRichItem(item: Prettify<InnerTubeRichGridItem>) {
  const content = item.richItemRenderer?.content;
  if (!content) {
    return "";
  }

  return thumbnailUrlFromContent(content);
}

type FindRichItemIndexParams = Prettify<{
  contents: Prettify<InnerTubeRichGridItem>[];
  videoId: string;
}>;

export function findRichItemIndex({ contents, videoId }: FindRichItemIndexParams) {
  return contents.findIndex(item => videoIdFromRichItem(item) === videoId);
}
