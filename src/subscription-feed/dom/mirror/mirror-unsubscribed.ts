import { channelIdsFromRichItem, isSemiSubscribedRichItem } from "@/subscription-feed/dom/rich-item";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import {
  isAnyChannelLeft,
  isEveryChannelLeft,
  isLeftChannel
} from "@/subscription-feed/youtube-api/subscribed-channels";

/** Whether the user just left one of the video's channels, which makes its absence from a response a real removal */
export function isFromLeftChannel(item: Prettify<InnerTubeRichGridItem>) {
  return isAnyChannelLeft() && channelIdsFromRichItem(item).some(isLeftChannel);
}

// Known from the unsubscribe itself, so these videos go without waiting for a response to drop them, and
// stay gone while YouTube still lists them. A collaboration stays for a collaborator still followed.
export function withoutUnsubscribedVideos(contents: Prettify<InnerTubeRichGridItem>[]) {
  if (!isAnyChannelLeft()) {
    return contents;
  }

  return contents.filter(item => isSemiSubscribedRichItem(item) || !isEveryChannelLeft(channelIdsFromRichItem(item)));
}
