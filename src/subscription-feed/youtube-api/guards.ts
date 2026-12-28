import type { z } from "@/shared/zod";
import { createGuard } from "@/shared/zod-guard";
import type {
  InnerTubeBrowseResponse,
  InnerTubeRichGridItem,
  InnerTubeRichItemContent,
  InnerTubeShelfRenderer,
  InnerTubeText,
  InnerTubeVideoRenderer,
  LockupViewModel,
  ShortsLockupViewModel
} from "@/subscription-feed/types/innertube";

import { browseResponseSchema, gridDataSchema, richItemDataSchema, richShelfDataSchema, shelfSchema } from "./schemas";
import {
  channelVideoPlayerRendererSchema,
  lockupSchema,
  shortsLockupSchema,
  videoRendererSchema
} from "./schemas-renderers";
import { relatedChipDataSchema, relatedSectionDataSchema, watchNextResponseSchema } from "./schemas-watch";

interface RichGridData {
  contents?: InnerTubeRichGridItem[];
}

interface RichItemData {
  content?: InnerTubeRichItemContent;
}

interface RichShelfData extends RichGridData {
  title?: InnerTubeText;
  isExpanded?: boolean;
}

// For a shape whose schema checks only the fields that identify it, while the type spells out the rest
function createShapeGuard<Shape>(schema: z.ZodType) {
  return (value: unknown): value is Shape => schema.safeParse(value).success;
}

export const isVideoRenderer = createShapeGuard<InnerTubeVideoRenderer>(videoRendererSchema);
export const isLockupViewModel = createShapeGuard<LockupViewModel>(
  lockupSchema.refine(({ contentId, videoId }) => !!(contentId || videoId))
);
export const isShortsLockupViewModel = createShapeGuard<ShortsLockupViewModel>(shortsLockupSchema.required());
export const isInnerTubeBrowseResponse = createShapeGuard<InnerTubeBrowseResponse>(browseResponseSchema);
export const isRichGridData = createShapeGuard<RichGridData>(gridDataSchema);
export const isRichItemData = createShapeGuard<RichItemData>(richItemDataSchema);
export const isRichShelfData = createShapeGuard<RichShelfData>(richShelfDataSchema);
export const isShelfRenderer = createShapeGuard<InnerTubeShelfRenderer>(shelfSchema.required());

export const isChannelVideoPlayerRenderer = createGuard(channelVideoPlayerRendererSchema);
export const isInnerTubeWatchNextResponse = createGuard(watchNextResponseSchema);
export const isRelatedSectionData = createGuard(relatedSectionDataSchema);
export const isRelatedChipData = createGuard(relatedChipDataSchema);
