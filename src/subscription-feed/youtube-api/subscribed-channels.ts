// The viewer's subscription set, read from the same guide payload YouTube builds its own sidebar from.
// One authenticated call returns every followed channel - inline entries plus everything behind the
// "Show more" expander - as both a channel id and a handle, so a shelf video can be judged locally.
//
// This replaces probing each video's watch page for a subscribed flag. That probe was the only source
// that reported the viewer's own state, but it cost a page-sized fetch per video, YouTube flags the
// resulting traffic as abuse, and on a brand account the watch page resolves the default account and
// reports every channel as unsubscribed. The guide carries the brand account's page id like the feed
// call does, so it answers for the account actually being viewed. The channels feed is not an
// alternative: it truncates past ~100 subscriptions, while the guide list is complete.
//
// The set only changes when the user subscribes or unsubscribes, which the monitor already watches
// for, so it is held for a long trust window. A new subscription drops it; a channel the user leaves is
// taken out of it on the spot and remembered as left for as long as the set is trusted, since YouTube may
// go on listing that channel for a while. A failed call backs off
// rather than retrying every poll, and callers treat a missing set as "keep everything".

import type { SubscriptionChange } from "@/shared/messaging";
import type { InnerTubeGuideResponse } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { channelHandleFromUrl } from "./channel-handle";
import { isInnerTubeGuideResponse } from "./guards";
import { SUBSCRIPTIONS_BROWSE_ID } from "./innertube-browse";
import { InnerTubeEndpoint, postInnerTube } from "./innertube-request";

const SUBSCRIPTIONS_TRUST_MS = 30 * 60 * 1000;
const FAILED_FETCH_BACKOFF_MS = 5 * 60 * 1000;

/** Every followed channel's id, with its handle when the guide gives one */
export type SubscribedChannels = Map<string, string | null>;

type GuideResponseItem = NonNullable<InnerTubeGuideResponse["items"]>[number];

let cachedChannels: SubscribedChannels | null = null;
let cachedUntil = 0;
let retryAfter = 0;
let pendingFetch: Promise<SubscribedChannels | null> | null = null;
const leftUntilByChannelId = new Map<string, number>();

function invalidateSubscriptionCache() {
  cachedChannels = null;
  cachedUntil = 0;
  retryAfter = 0;
}

export function isLeftChannel(channelId: string) {
  return (leftUntilByChannelId.get(channelId) ?? 0) > Date.now();
}

export function isAnyChannelLeft() {
  return [...leftUntilByChannelId.keys()].some(isLeftChannel);
}

// A video of several channels counts only once the others are known not to be followed either
export function isEveryChannelLeft(channelIds: string[]) {
  const otherChannelIds = channelIds.filter(channelId => !isLeftChannel(channelId));
  if (otherChannelIds.length === channelIds.length) {
    return false;
  }

  return (
    otherChannelIds.length === 0 ||
    (!!cachedChannels &&
      !isAnyChannelSubscribed({
        subscribed: cachedChannels,
        channelIds: otherChannelIds
      }))
  );
}

type IsAnyChannelSubscribedParams = Prettify<{
  subscribed: SubscribedChannels;
  channelIds: string[];
}>;

export function isAnyChannelSubscribed({ subscribed, channelIds }: IsAnyChannelSubscribedParams) {
  return channelIds.some(channelId => subscribed.has(channelId));
}

export function recordSubscriptionChange({ channelIds, isSubscribed }: SubscriptionChange) {
  const isChannelUnknown = channelIds.length === 0;
  if (isSubscribed || isChannelUnknown) {
    invalidateSubscriptionCache();
  }

  for (const channelId of channelIds) {
    if (isSubscribed) {
      leftUntilByChannelId.delete(channelId);
      continue;
    }

    leftUntilByChannelId.set(channelId, Date.now() + SUBSCRIPTIONS_TRUST_MS);
    cachedChannels?.delete(channelId);
  }
}

function subscriptionItems({ guideSubscriptionsSectionRenderer, guideSectionRenderer }: GuideResponseItem) {
  const collapsibleSection = guideSectionRenderer?.items?.find(
    ({ guideCollapsibleSectionEntryRenderer: section }) =>
      section?.headerEntry?.guideEntryRenderer?.navigationEndpoint?.browseEndpoint?.browseId === SUBSCRIPTIONS_BROWSE_ID
  );
  return (
    guideSubscriptionsSectionRenderer?.items ??
    collapsibleSection?.guideCollapsibleSectionEntryRenderer?.sectionItems ??
    []
  );
}

function channelEntries(response: InnerTubeGuideResponse) {
  return (response.items ?? [])
    .flatMap(subscriptionItems)
    .flatMap(item => [
      item.guideEntryRenderer,
      ...(item.guideCollapsibleEntryRenderer?.expandableItems ?? []).map(expandable => expandable.guideEntryRenderer)
    ]);
}

function toSubscribedChannels(response: InnerTubeGuideResponse) {
  const channels: SubscribedChannels = new Map();
  for (const entry of channelEntries(response)) {
    const { browseId, canonicalBaseUrl } = entry?.navigationEndpoint?.browseEndpoint ?? {};
    if (browseId && !isLeftChannel(browseId)) {
      channels.set(browseId, channelHandleFromUrl(canonicalBaseUrl));
    }
  }
  return channels;
}

async function fetchGuideChannels() {
  const response = await postInnerTube({ endpoint: InnerTubeEndpoint.Guide });
  if (!isInnerTubeGuideResponse(response)) {
    return null;
  }

  const channels = toSubscribedChannels(response);
  return channels.size > 0 ? channels : null;
}

async function refreshSubscribedChannels() {
  const channels = await fetchGuideChannels();
  if (!channels) {
    retryAfter = Date.now() + FAILED_FETCH_BACKOFF_MS;
    return null;
  }

  cachedChannels = channels;
  cachedUntil = Date.now() + SUBSCRIPTIONS_TRUST_MS;
  return channels;
}

export async function resolveSubscribedChannels() {
  const isChannelCacheFresh = cachedChannels && cachedUntil > Date.now();
  if (isChannelCacheFresh) {
    return cachedChannels;
  }

  if (retryAfter > Date.now()) {
    return null;
  }

  pendingFetch ??= refreshSubscribedChannels().finally(() => {
    pendingFetch = null;
  });
  return pendingFetch;
}
