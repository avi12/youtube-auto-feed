import { z } from "@/shared/zod";
import { optionalObject, thumbnailSchema, titleSchema } from "@/subscription-feed/youtube-api/schemas-renderers";

// The mobile site's feed: the same rich grid as desktop, with its own video renderer.

const timeStatusOverlaySchema = z.looseObject({
  thumbnailOverlayTimeStatusRenderer: optionalObject({ style: z.string().optional() })
});

const mobileVideoSchema = z.looseObject({
  videoId: z.string(),
  headline: titleSchema.optional(),
  shortViewCountText: titleSchema.optional(),
  publishedTimeText: titleSchema.optional(),
  lengthText: titleSchema.optional(),
  thumbnail: optionalObject({ thumbnails: z.array(thumbnailSchema) }),
  thumbnailOverlays: z.array(timeStatusOverlaySchema).optional()
});

export const mobileGridItemSchema = z.looseObject({
  richItemRenderer: optionalObject({
    content: optionalObject({ videoWithContextRenderer: mobileVideoSchema.optional() })
  }),
  richSectionRenderer: optionalObject({}),
  continuationItemRenderer: optionalObject({})
});

export const mobileGridElementSchema = z.looseObject({ data: z.looseObject({ targetId: z.string() }) });

export const mobileTileElementSchema = z.looseObject({ data: z.looseObject({}) });

const mobileTabSchema = z.looseObject({
  tabRenderer: optionalObject({
    content: optionalObject({
      richGridRenderer: optionalObject({ contents: z.array(mobileGridItemSchema) })
    })
  })
});

export const mobileBrowseResponseSchema = z.looseObject({
  contents: z.looseObject({
    singleColumnBrowseResultsRenderer: z.looseObject({ tabs: z.array(mobileTabSchema) })
  })
});

export type MobileGridItem = z.infer<typeof mobileGridItemSchema>;
