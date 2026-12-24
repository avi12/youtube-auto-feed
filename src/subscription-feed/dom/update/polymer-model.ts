import { z } from "@/shared/zod";
import { createGuard } from "@/shared/zod-guard";
import type {
  InnerTubeVideoRenderer,
  LockupViewModel,
  ShortsLockupViewModel
} from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { elementData, writeElementData } from "@/subscription-feed/utils/element-data";
import { isLockupViewModel, isShortsLockupViewModel } from "@/subscription-feed/youtube-api/guards";
import { richItemContentSchema } from "@/subscription-feed/youtube-api/schemas";

import { mergeLockupViewModel } from "./lockup-model";

export { syncGridModelItem } from "./polymer-sync-model";

// Writes back into Polymer's data binding. A video may appear in the rich grid root, inside one or
// more rich shelves, and inside a legacy inner shelf; syncGridModelItem updates every position so
// Polymer re-renders all copies. applyPolymerUpdate is the preferred entry for element-bound updates.

const itemDataSchema = z.looseObject({ content: richItemContentSchema.optional().catch(undefined) });
const isLockupHost = createGuard(z.looseObject({ lockupViewModel: z.looseObject({}) }));
const isShortsLockupHost = createGuard(z.looseObject({ shortsLockupViewModel: z.looseObject({}) }));

type ApplyPolymerUpdateParams = Prettify<{
  elItem: HTMLElement;
  rawRenderer: Prettify<InnerTubeVideoRenderer> | Prettify<LockupViewModel> | Prettify<ShortsLockupViewModel>;
}>;

export function applyPolymerUpdate({ elItem, rawRenderer }: ApplyPolymerUpdateParams) {
  const parsedItemData = itemDataSchema.safeParse(elementData(elItem));
  if (!parsedItemData.success) {
    return;
  }

  const itemData = parsedItemData.data;
  const content = itemData.content;
  if (!content) {
    writeElementData({
      element: elItem,
      data: rawRenderer
    });
    return;
  }

  function writeContent(changed: object) {
    writeElementData({
      element: elItem,
      data: {
        ...itemData,
        content: {
          ...content,
          ...changed
        }
      }
    });
  }

  const { lockupViewModel: existingLockup } = content;
  const isLockupPair = isLockupViewModel(existingLockup) && isLockupViewModel(rawRenderer);
  if (isLockupPair) {
    const merged = mergeLockupViewModel({
      existing: existingLockup,
      incoming: rawRenderer
    });
    const elLockup = elItem.querySelector<HTMLElement>("yt-lockup-view-model");
    if (elLockup && isLockupHost(elLockup)) {
      Object.assign(elLockup, { lockupViewModel: merged });
      return;
    }

    writeContent({ lockupViewModel: merged });
    return;
  }

  const isShortsLockupSwap =
    isShortsLockupViewModel(content.shortsLockupViewModel) && isShortsLockupViewModel(rawRenderer);
  if (isShortsLockupSwap) {
    const elShortsLockup = elItem.querySelector<HTMLElement>("yt-shorts-lockup-view-model");
    if (elShortsLockup && isShortsLockupHost(elShortsLockup)) {
      Object.assign(elShortsLockup, { shortsLockupViewModel: rawRenderer });
      return;
    }

    writeContent({ shortsLockupViewModel: rawRenderer });
    return;
  }

  if (content.videoRenderer) {
    writeContent({ videoRenderer: rawRenderer });
    return;
  }

  if (content.gridVideoRenderer) {
    writeContent({ gridVideoRenderer: rawRenderer });
    return;
  }

  if (content.richGridMediaRenderer) {
    writeContent({
      richGridMediaRenderer: {
        ...content.richGridMediaRenderer,
        content: {
          ...content.richGridMediaRenderer.content,
          videoRenderer: rawRenderer
        }
      }
    });
  }
}
