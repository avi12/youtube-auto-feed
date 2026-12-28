import { z } from "@/shared/zod";

// Zod mirrors of the InnerTube renderer shapes. Fields are optional and looseObject passes unmodelled
// siblings through; the discriminating fields are made required only in guards.ts.

/** An object that may be absent, whose unmodelled fields pass through. InnerTube nests these several levels deep. */
export function optionalObject<Shape extends z.core.$ZodLooseShape>(shape: Shape) {
  return z.looseObject(shape).optional();
}

export const titleSchema = z.looseObject({
  runs: z.array(z.looseObject({ text: z.string() })).optional(),
  simpleText: z.string().optional()
});

export const thumbnailSchema = z.looseObject({
  url: z.string(),
  width: z.number().optional(),
  height: z.number().optional()
});

export const videoRendererSchema = z.looseObject({ videoId: z.string() });

export const channelVideoPlayerRendererSchema = z.looseObject({
  videoId: z.string(),
  title: titleSchema.optional(),
  viewCountText: titleSchema.optional(),
  publishedTimeText: titleSchema.optional()
});

export const reelWatchEndpointSchema = z.looseObject({ videoId: z.string() });

export const lockupSchema = z.looseObject({
  contentId: z.string().optional(),
  videoId: z.string().optional()
});

export const shortsLockupSchema = z.looseObject({
  onTap: optionalObject({
    innertubeCommand: optionalObject({ reelWatchEndpoint: reelWatchEndpointSchema.optional() })
  })
});

export const richItemContentSchema = z.looseObject({
  videoRenderer: videoRendererSchema.optional(),
  gridVideoRenderer: videoRendererSchema.optional(),
  richGridMediaRenderer: optionalObject({
    content: optionalObject({ videoRenderer: videoRendererSchema.optional() })
  }),
  lockupViewModel: lockupSchema.optional(),
  shortsLockupViewModel: shortsLockupSchema.optional()
});
