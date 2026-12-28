import { isPolymerElement } from "@/subscription-feed/utils/polymer";
import { isRichGridData } from "@/subscription-feed/youtube-api/guards";

import { GRID_SELECTOR } from "./selectors";

// The page's rich grid with the items its model holds, once YouTube has filled it with data.
export function readFeedGrid() {
  const elGrid = document.querySelector(GRID_SELECTOR);
  return elGrid && isPolymerElement(elGrid) && isRichGridData(elGrid.data)
    ? {
        elGrid,
        contents: elGrid.data.contents ?? []
      }
    : null;
}
