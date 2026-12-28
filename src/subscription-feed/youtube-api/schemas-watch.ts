import { z } from "@/shared/zod";

import { optionalObject, richItemContentSchema, thumbnailSchema, titleSchema } from "./schemas-renderers";

// The watch page's /next payload. The page itself is built from it, so the same shape describes both a
// fresh fetch and the copy the page keeps on ytd-watch-flexy: the video's own title, the channel row,
// the related list (first page, chip reloads and scroll pages), and the suggestions the player paints
// on its end screen. The first related page wraps its videos in an item section; chip reloads and
// scroll pages list them bare. Videos themselves are left to the shared lockup guards.

const watchNextFeedLeafSchema = z.looseObject({
  continuationItemRenderer: optionalObject({
    continuationEndpoint: optionalObject({
      continuationCommand: optionalObject({ token: z.string().optional() })
    })
  })
});

export const watchNextFeedItemSchema = watchNextFeedLeafSchema.extend({
  itemSectionRenderer: optionalObject({
    targetId: z.string().optional(),
    contents: z.array(watchNextFeedLeafSchema).optional()
  })
});

const watchNextFeedContinuationSchema = optionalObject({
  targetId: z.string().optional(),
  continuationItems: z.array(watchNextFeedItemSchema).optional()
});

const thumbnailListSchema = optionalObject({ thumbnails: z.array(thumbnailSchema).optional() });

export const endScreenVideoRendererSchema = z.looseObject({
  videoId: z.string(),
  title: titleSchema.optional(),
  thumbnail: thumbnailListSchema,
  shortViewCountText: titleSchema.optional(),
  publishedTimeText: titleSchema.optional()
});

const watchInfoSchema = z.looseObject({
  videoPrimaryInfoRenderer: optionalObject({
    title: titleSchema.optional(),
    updatedMetadataEndpoint: optionalObject({
      updatedMetadataEndpoint: z.looseObject({
        videoId: z.string(),
        initialDelayMs: z.number().optional(),
        params: z.string().optional()
      })
    })
  }),
  videoSecondaryInfoRenderer: optionalObject({
    owner: optionalObject({
      videoOwnerRenderer: optionalObject({ subscriberCountText: titleSchema.optional() })
    })
  })
});

export const watchNextResponseSchema = z.looseObject({
  currentVideoEndpoint: optionalObject({
    watchEndpoint: optionalObject({ videoId: z.string().optional() })
  }),
  contents: optionalObject({
    twoColumnWatchNextResults: optionalObject({
      results: optionalObject({
        results: optionalObject({ contents: z.array(watchInfoSchema).optional() })
      }),
      secondaryResults: optionalObject({
        secondaryResults: optionalObject({ results: z.array(watchNextFeedItemSchema).optional() })
      })
    })
  }),
  playerOverlays: optionalObject({
    playerOverlayRenderer: optionalObject({
      endScreen: optionalObject({
        watchNextEndScreenRenderer: optionalObject({
          results: z
            .array(z.looseObject({ endScreenVideoRenderer: endScreenVideoRendererSchema.optional() }))
            .optional()
        })
      }),
      autoplay: optionalObject({
        playerOverlayAutoplayRenderer: optionalObject({
          videoId: z.string().optional(),
          videoTitle: titleSchema.optional(),
          shortViewCountText: titleSchema.optional(),
          publishedTimeText: titleSchema.optional(),
          background: thumbnailListSchema
        })
      })
    })
  }),
  onResponseReceivedEndpoints: z
    .array(
      z.looseObject({
        appendContinuationItemsAction: watchNextFeedContinuationSchema,
        reloadContinuationItemsCommand: watchNextFeedContinuationSchema
      })
    )
    .optional()
});

// The related list's item section as the page holds it: one lockup (or the scroll continuation) per item.
export const relatedSectionDataSchema = z.looseObject({ contents: z.array(richItemContentSchema).optional() });

// A chip above the related list. "All" keeps the list the page loaded with as a cache to restore from;
// every other chip names its own feed with a continuation token.
export const relatedChipDataSchema = z.looseObject({
  navigationEndpoint: optionalObject({
    continuationCommand: optionalObject({ token: z.string() }),
    relatedChipCommand: relatedSectionDataSchema.optional()
  })
});
