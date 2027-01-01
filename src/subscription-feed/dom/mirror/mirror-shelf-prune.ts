import { warnInDev } from "@/shared/warn-in-dev";
import {
  channelIdsFromRichItem,
  isSemiSubscribedRichItem,
  videoIdFromRichItem
} from "@/subscription-feed/dom/rich-item";
import { pageSignal } from "@/subscription-feed/page-signal";
import type { InnerTubeRichGridItem } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { fetchVideoChannel } from "@/subscription-feed/youtube-api/oembed";
import {
  isAnyChannelSubscribed,
  isEveryChannelLeft,
  resolveSubscribedChannels,
  type SubscribedChannels
} from "@/subscription-feed/youtube-api/subscribed-channels";

import { videoEntries, videoIdsIn, withoutUnsubscribedVideos } from "./mirror-band";
import { writeShelf } from "./mirror-shelf-write";
import { usableShelves } from "./mirror-tiles";

// Rich shelves (Most relevant, Shorts) keep their own video copies, so unsubscribing from a channel or a
// video being deleted has to be reconciled here - the inline reflow only touches the Latest band, which
// stays driven purely by API mirroring. YouTube also inconsistently omits still-valid shelf videos from a
// poll, so absence alone is not trusted to mean "gone". Each shelf video is kept while it is BOTH from a
// still-subscribed channel AND still present.
//
// Subscription is settled locally against the viewer's subscribed-channel set, which one guide call
// returns whole. A regular video's lockup carries its channel ids - every collaborator's, for a collab -
// so the video stays while any one of them is subscribed. A Short carries none, and its uploader comes
// from the same light oEmbed call that reports deletion, matched by handle. Deletion is checked only for
// a Short or a video missing from this poll; a present regular video is known to exist. A restriction-only
// or transient failure leaves the video available and its channel unknown, so it is kept; insertion stays
// Latest-only - this step never adds to a shelf.

const RESOLVED_TRUST_MS = 5 * 60 * 1000;
const MAX_CHANNEL_LOOKUPS_PER_POLL = 16;

type RichGridItem = Prettify<InnerTubeRichGridItem>;
type CachedVideoChannel = Awaited<ReturnType<typeof fetchVideoChannel>> & { until: number };

interface PruneBudget {
  channelLookups: number;
}

const channelByVideoId = new Map<string, CachedVideoChannel>();

// oEmbed reports a video's uploader handle and whether it still exists - a 404 means it is genuinely
// gone. The verdict is cached for a trust window and the calls are capped per poll, so a first load of
// many Shorts spreads over a couple of polls rather than firing dozens of requests at once. When the
// budget is spent nothing is known about the video, and the caller keeps it.
type LookupVideoChannelParams = Prettify<{
  videoId: string;
  budget: PruneBudget;
}>;

async function lookupVideoChannel({ videoId, budget }: LookupVideoChannelParams) {
  const remembered = channelByVideoId.get(videoId);
  if (remembered && remembered.until > Date.now()) {
    return remembered;
  }

  if (budget.channelLookups >= MAX_CHANNEL_LOOKUPS_PER_POLL) {
    return null;
  }

  budget.channelLookups++;
  const channel = await fetchVideoChannel({
    videoId,
    signal: pageSignal
  });
  channelByVideoId.set(videoId, {
    ...channel,
    until: Date.now() + RESOLVED_TRUST_MS
  });
  return channel;
}

// A shelf video is removable when the user just left its channels, when it is genuinely deleted, or when none
// of its channels is subscribed - the last only on the word of a set that was read whole.
// The oEmbed lookup runs only where it can decide something: a Short, whose uploader it is the only
// source for, or a video the poll dropped, which it can confirm as deleted.
type IsRemovableParams = Prettify<{
  videoId: string;
  item: RichGridItem;
  isAbsent: boolean;
  subscribed: SubscribedChannels | null;
  budget: PruneBudget;
}>;

async function isRemovable({ videoId, item, isAbsent, subscribed, budget }: IsRemovableParams) {
  const channelIds = channelIdsFromRichItem(item);
  if (isEveryChannelLeft(channelIds)) {
    return true;
  }

  const isLookupNeeded = channelIds.length === 0 || isAbsent;
  const resolved = isLookupNeeded
    ? await lookupVideoChannel({
        videoId,
        budget
      })
    : null;
  if (resolved && !resolved.isAvailable) {
    return true;
  }

  if (!subscribed) {
    return false;
  }

  if (channelIds.length > 0) {
    return !isAnyChannelSubscribed({
      subscribed,
      channelIds
    });
  }

  return !!resolved?.handle && ![...subscribed.values()].includes(resolved.handle);
}

// Latest lists followed channels only, so a channel there that the set lacks means the guide was not read
// whole - YouTube has moved its subscriptions around before - and nothing may be removed on its word.
async function resolveWholeSubscribedSet(apiContents: RichGridItem[]) {
  const subscribed = await resolveSubscribedChannels();
  if (!subscribed) {
    return null;
  }

  const latestChannelIds = videoEntries(withoutUnsubscribedVideos(apiContents))
    .filter(({ item }) => !isSemiSubscribedRichItem(item))
    .map(({ item }) => channelIdsFromRichItem(item))
    .filter(channelIds => channelIds.length > 0);
  const isComplete =
    latestChannelIds.length > 0 &&
    latestChannelIds.every(channelIds =>
      isAnyChannelSubscribed({
        subscribed,
        channelIds
      })
    );
  if (!isComplete) {
    warnInDev("Latest shows a channel the guide does not list, so shelves keep videos of channels no longer followed");
  }

  return isComplete ? subscribed : null;
}

export async function pruneUnsubscribedShelfVideos(apiContents: RichGridItem[]) {
  if (apiContents.length === 0 || usableShelves().length === 0) {
    return;
  }

  const subscribed = await resolveWholeSubscribedSet(apiContents);
  const apiVideoIds = videoIdsIn(
    apiContents.flatMap(item => [item, ...(item.richSectionRenderer?.content?.richShelfRenderer?.contents ?? [])])
  );
  const shelfItemByVideoId = new Map(
    videoEntries(usableShelves().flatMap(shelf => shelf.contents))
      .filter(({ item }) => !isSemiSubscribedRichItem(item))
      .map(({ videoId, item }) => [videoId, item])
  );
  for (const videoId of channelByVideoId.keys()) {
    if (!shelfItemByVideoId.has(videoId)) {
      channelByVideoId.delete(videoId);
    }
  }

  const budget: PruneBudget = { channelLookups: 0 };
  const removableVideoIds = new Set<string>();
  await Promise.all(
    [...shelfItemByVideoId].map(async ([videoId, item]) => {
      const isVideoRemovable = await isRemovable({
        videoId,
        item,
        isAbsent: !apiVideoIds.has(videoId),
        subscribed,
        budget
      });
      if (isVideoRemovable) {
        removableVideoIds.add(videoId);
      }
    })
  );

  if (removableVideoIds.size === 0) {
    return;
  }

  for (const { elShelf, contents } of usableShelves()) {
    writeShelf({
      elShelf,
      currentContents: contents,
      contents: contents.filter(
        item => isSemiSubscribedRichItem(item) || !removableVideoIds.has(videoIdFromRichItem(item) ?? "")
      )
    }).catch(() => {});
  }
}
