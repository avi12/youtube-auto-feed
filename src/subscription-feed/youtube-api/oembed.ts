import { z } from "@/shared/zod";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { channelHandleFromUrl } from "./channel-handle";
import { sendOwnRequest } from "./own-request";

// YouTube's public oEmbed endpoint resolves a video's uploader channel - as a @handle - and signals
// whether the video still exists, for a few hundred bytes instead of the tens of KB an authenticated
// /player call costs. It is unauthenticated, so it cannot report the viewer's subscription state; the
// caller tests the returned handle against the subscribed-channel set. A 404 means the video is gone
// (deleted or never existed). Any other non-OK response (embedding disabled, age or members restricted,
// private) is reported as still-available with an unknown channel, so a valid video is never removed on
// a transient or restriction-only failure - only a definitive 404 or a known-unsubscribed channel does.

const NOT_FOUND = 404;
/** The oEmbed payload, or null when the request failed or the body is not one */
const oembedSchema = z.looseObject({ author_url: z.string().optional() }).nullable().catch(null);

async function readVideoChannel(response: Response) {
  if (response.status === NOT_FOUND) {
    return {
      handle: null,
      isAvailable: false
    };
  }

  const oembed = oembedSchema.parse(response.ok ? await response.json() : null);
  return {
    handle: channelHandleFromUrl(oembed?.author_url),
    isAvailable: true
  };
}

type FetchVideoChannelParams = Prettify<{
  videoId: string;
  signal: AbortSignal;
}>;

export async function fetchVideoChannel({ videoId, signal }: FetchVideoChannelParams) {
  const channel = await sendOwnRequest({
    url: `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
    read: readVideoChannel,
    signal
  });
  return (
    channel ?? {
      handle: null,
      isAvailable: true
    }
  );
}
