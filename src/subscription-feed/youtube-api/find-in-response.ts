// YouTube moves things around inside its responses without notice. What is recognisable on its own is found
// wherever it sits, so a new nesting changes nothing here.

import { z } from "@/shared/zod";
import { createGuard } from "@/shared/zod-guard";

import { channelHandleFromUrl } from "./channel-handle";

const isChannelEndpoint = createGuard(
  z.looseObject({
    browseId: z.string().regex(/^UC[\w-]{22}$/),
    canonicalBaseUrl: z.string().optional()
  })
);

// Checked by hand: the walk visits every object of a feed, where a schema per object would cost
function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Walks the whole data, however deep
 *
 * @yields Every object in it
 */
export function* objectsIn(data: unknown) {
  const stack = [data];
  while (stack.length > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      stack.push(...node);
    } else if (isObjectRecord(node)) {
      yield node;
      stack.push(...Object.values(node));
    }
  }
}

/** The handle, when given, of every channel the data links to, by channel id */
export function linkedChannels(data: unknown) {
  const channels = new Map<string, string | null>();
  for (const { browseEndpoint } of objectsIn(data)) {
    if (browseEndpoint && isChannelEndpoint(browseEndpoint)) {
      const { browseId, canonicalBaseUrl } = browseEndpoint;
      channels.set(browseId, channelHandleFromUrl(canonicalBaseUrl) ?? channels.get(browseId) ?? null);
    }
  }
  return channels;
}
