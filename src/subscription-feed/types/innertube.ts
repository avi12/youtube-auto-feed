import type { z } from "@/shared/zod";
import type { channelVideoPlayerRendererSchema, titleSchema } from "@/subscription-feed/youtube-api/schemas-renderers";
import type {
  endScreenVideoRendererSchema,
  relatedChipDataSchema,
  relatedSectionDataSchema,
  watchNextFeedItemSchema,
  watchNextResponseSchema
} from "@/subscription-feed/youtube-api/schemas-watch";

import type { ImageSource, LockupViewModel, ShortsLockupViewModel } from "./innertube-lockup";

export * from "./innertube-lockup";

// Payloads modelled in full by a Zod schema are read straight off it. The video renderers and the browse
// envelopes are written out below, since their schemas only validate the fields that identify them.

export type InnerTubeText = z.infer<typeof titleSchema>;
export type ChannelVideoPlayerRenderer = z.infer<typeof channelVideoPlayerRendererSchema>;
export type InnerTubeWatchNextResponse = z.infer<typeof watchNextResponseSchema>;
export type WatchNextFeedItem = z.infer<typeof watchNextFeedItemSchema>;
export type EndScreenVideoRenderer = z.infer<typeof endScreenVideoRendererSchema>;
export type RelatedSectionData = z.infer<typeof relatedSectionDataSchema>;
export type RelatedChipData = z.infer<typeof relatedChipDataSchema>;

export enum BadgeStyle {
  LiveNow = "BADGE_STYLE_TYPE_LIVE_NOW",
  Upcoming = "BADGE_STYLE_TYPE_UPCOMING"
}

export enum OverlayStyle {
  Live = "LIVE",
  Upcoming = "UPCOMING"
}

export interface InnerTubeVideoRenderer {
  videoId: string;
  title: InnerTubeText;
  thumbnail: { thumbnails: ImageSource[] };
  badges?: {
    metadataBadgeRenderer?: { style: BadgeStyle };
  }[];
  thumbnailOverlays?: {
    thumbnailOverlayTimeStatusRenderer?: { style: OverlayStyle };
  }[];
  viewCountText?: InnerTubeText;
  shortViewCountText?: { simpleText?: string };
  publishedTimeText?: { simpleText?: string };
  navigationEndpoint?: {
    reelWatchEndpoint?: { videoId: string };
  };
  upcomingEventData?: { startTime?: string };
}

export interface InnerTubeRichItemContent {
  videoRenderer?: InnerTubeVideoRenderer;
  gridVideoRenderer?: InnerTubeVideoRenderer;
  richGridMediaRenderer?: {
    content?: { videoRenderer?: InnerTubeVideoRenderer };
  };
  lockupViewModel?: LockupViewModel;
  shortsLockupViewModel?: ShortsLockupViewModel;
}

interface ShelfTitle {
  runs: { text: string }[];
}

interface InnerTubeRichShelfRenderer {
  title: ShelfTitle;
  contents: {
    richItemRenderer?: { content: InnerTubeRichItemContent };
  }[];
}

interface ShelfItemList {
  items: Pick<InnerTubeRichItemContent, "videoRenderer" | "gridVideoRenderer">[];
}

export interface InnerTubeShelfRenderer {
  title: ShelfTitle;
  content: {
    horizontalListRenderer?: ShelfItemList;
    gridRenderer?: ShelfItemList;
  };
}

export interface InnerTubeRichGridItem {
  richSectionRenderer?: {
    content: {
      richShelfRenderer?: InnerTubeRichShelfRenderer;
      shelfRenderer?: InnerTubeShelfRenderer;
    };
  };
  richItemRenderer?: {
    content: InnerTubeRichItemContent;
    // Set by YouTube Semi-Subscribe on the videos it lists from channels the viewer is not subscribed to
    yssSemiSubscribed?: boolean;
  };
  continuationItemRenderer?: object;
}

export interface InnerTubeBrowseResponse {
  contents: {
    twoColumnBrowseResultsRenderer: {
      tabs: {
        tabRenderer: {
          content: {
            richGridRenderer?: {
              contents: InnerTubeRichGridItem[];
              // Set by YouTube Semi-Subscribe: the videos it hides, left out of the contents
              yssHiddenVideoIds?: string[];
            };
            sectionListRenderer?: {
              contents: {
                itemSectionRenderer?: { contents: { shelfRenderer?: InnerTubeShelfRenderer }[] };
              }[];
            };
          };
        };
      }[];
    };
  };
}

interface YouTubeInnertubeConfig {
  INNERTUBE_CONTEXT_CLIENT_NAME?: number;
  INNERTUBE_CONTEXT?: {
    client: { clientVersion: string };
  };
  HL?: string;
  // Set when the signed-in identity is a brand account. InnerTube resolves the default account
  // without it, which for a brand account means a feed with no subscriptions at all.
  DELEGATED_SESSION_ID?: string;
  SESSION_INDEX?: string;
}

declare global {
  // The client config YouTube exposes to its own page (MAIN-world content scripts)
  const ytcfg: { get<T extends keyof YouTubeInnertubeConfig>(key: T): YouTubeInnertubeConfig[T] } | undefined;
}
