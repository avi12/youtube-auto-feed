import { z } from "@/shared/zod";
import { createGuard } from "@/shared/zod-guard";
import { GRID_SELECTOR } from "@/subscription-feed/dom/mirror/mirror-constants";
import { findRichItemIndex } from "@/subscription-feed/dom/rich-item";
import type { LockupViewModel } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { elementData } from "@/subscription-feed/utils/element-data";
import {
  isLockupViewModel,
  isRichGridData,
  isRichShelfData,
  type RichGridData
} from "@/subscription-feed/youtube-api/guards";

import { mutateLockupViewModelInPlace } from "./lockup-mutate-in-place";

// mutateLockupMetadata walks every location where the lockup lives: the element's own data, the
// grid's data.contents, and every rich shelf's contents.

type MutateLockupMetadataParams = Prettify<{
  videoId: string;
  elItem: HTMLElement;
  incoming: Prettify<LockupViewModel>;
  preserveContentImage: boolean;
}>;

const isLockupItemData = createGuard(z.looseObject({ content: z.looseObject({ lockupViewModel: z.unknown() }) }));

type MutateLockupsInContainersParams = Prettify<{
  selector: string;
  isUsable: (data: unknown) => data is RichGridData;
  videoId: string;
  mutateOne: (candidate: unknown) => void;
}>;

function mutateLockupsInContainers({ selector, isUsable, videoId, mutateOne }: MutateLockupsInContainersParams) {
  for (const elContainer of document.querySelectorAll<PolymerElement>(selector)) {
    if (!isUsable(elContainer.data)) {
      continue;
    }

    const { contents = [] } = elContainer.data;
    const iItem = findRichItemIndex({
      contents,
      videoId
    });
    const content = iItem < 0 ? undefined : contents[iItem]?.richItemRenderer?.content;
    if (content) {
      mutateOne(content.lockupViewModel);
    }
  }
}

export function mutateLockupMetadata({ videoId, elItem, incoming, preserveContentImage }: MutateLockupMetadataParams) {
  const seenLockups = new Set<LockupViewModel>();
  function mutateOne(candidate: unknown) {
    const isReusableLockup = isLockupViewModel(candidate) && !seenLockups.has(candidate);
    if (!isReusableLockup) {
      return;
    }

    seenLockups.add(candidate);
    mutateLockupViewModelInPlace({
      existing: candidate,
      incoming,
      preserveContentImage
    });
  }

  const itemData = elementData(elItem);
  if (isLockupItemData(itemData)) {
    mutateOne(itemData.content.lockupViewModel);
  }

  mutateLockupsInContainers({
    selector: GRID_SELECTOR,
    isUsable: isRichGridData,
    videoId,
    mutateOne
  });
  mutateLockupsInContainers({
    selector: "ytd-rich-shelf-renderer",
    isUsable: isRichShelfData,
    videoId,
    mutateOne
  });
}
