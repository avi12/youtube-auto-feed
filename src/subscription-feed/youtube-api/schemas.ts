import { z } from "@/shared/zod";

import { optionalObject, richItemContentSchema, titleSchema } from "./schemas-renderers";

// The browse envelopes around the video renderers, and the Polymer `.data` the page builds from them.

const richItemRendererSchema = optionalObject({
  content: richItemContentSchema.optional(),
  yssSemiSubscribed: z.boolean().optional()
});

const richShelfSchema = z.looseObject({
  title: titleSchema.optional(),
  contents: z.array(z.looseObject({ richItemRenderer: richItemRendererSchema })).optional()
});

const shelfItemListSchema = optionalObject({ items: z.array(richItemContentSchema).optional() });

export const shelfSchema = z.looseObject({
  title: titleSchema.optional(),
  content: optionalObject({
    horizontalListRenderer: shelfItemListSchema,
    gridRenderer: shelfItemListSchema
  })
});

const richGridContentsSchema = z.array(
  z.looseObject({
    richItemRenderer: richItemRendererSchema,
    richSectionRenderer: optionalObject({
      content: optionalObject({
        richShelfRenderer: richShelfSchema.optional(),
        shelfRenderer: shelfSchema.optional()
      })
    })
  })
);

const sectionListContentsSchema = z.array(
  z.looseObject({
    itemSectionRenderer: optionalObject({
      contents: z.array(z.looseObject({ shelfRenderer: shelfSchema.optional() })).optional()
    })
  })
);

const browseTabSchema = z.looseObject({
  tabRenderer: optionalObject({
    content: optionalObject({
      richGridRenderer: optionalObject({
        contents: richGridContentsSchema.optional(),
        yssHiddenVideoIds: z.array(z.string()).optional()
      }),
      sectionListRenderer: optionalObject({ contents: sectionListContentsSchema.optional() })
    })
  })
});

export const browseResponseSchema = z.looseObject({
  contents: z.looseObject({
    twoColumnBrowseResultsRenderer: optionalObject({ tabs: z.array(browseTabSchema).optional() })
  })
});

export const gridDataSchema = z.looseObject({ contents: richGridContentsSchema.optional() });

export const richItemDataSchema = z.looseObject({ content: richItemContentSchema.optional() });

export const gridVideoDataSchema = z.looseObject({ videoId: z.string().optional() });

export const richShelfDataSchema = richShelfSchema.extend({ isExpanded: z.boolean().optional() });
