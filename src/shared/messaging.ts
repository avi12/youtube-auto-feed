import type { Prettify } from "@/subscription-feed/types/prettify";

import { z } from "./zod";
import { createGuard } from "./zod-guard";

const CHANNEL_NAME = "ytaf";

const subscriptionChangeSchema = z.object({
  type: z.literal("subscription-change"),
  channelIds: z.array(z.string()),
  isSubscribed: z.boolean()
});

type YtafMessage = z.infer<typeof subscriptionChangeSchema>;
export type SubscriptionChange = Omit<YtafMessage, "type">;

const isYtafMessage = createGuard(subscriptionChangeSchema);

type OnMessageParams = Prettify<{
  type: YtafMessage["type"];
  handler: (message: YtafMessage) => void;
}>;
// Reaches every YouTube tab, the sending one included: each side opens a channel of its own
export const ytafChannel = {
  sendMessage(message: YtafMessage) {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage(message);
    channel.close();
  },
  onMessage({ type, handler }: OnMessageParams) {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = ({ data }) => {
      const isMatchingMessage = isYtafMessage(data) && data.type === type;
      if (isMatchingMessage) {
        handler(data);
      }
    };
  }
};
