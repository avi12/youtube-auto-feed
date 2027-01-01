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

interface ListenParams {
  handler: (change: SubscriptionChange) => void;
  signal: AbortSignal;
}

// Reaches every YouTube tab, the sending one included: each side opens a channel of its own
export const ytafChannel = {
  sendMessage(message: YtafMessage) {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage(message);
    channel.close();
  },
  onMessage({ handler, signal }: ListenParams) {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = ({ data }) => {
      if (isYtafMessage(data)) {
        handler(data);
      }
    };
    signal.addEventListener("abort", () => channel.close(), { once: true });
  }
};
