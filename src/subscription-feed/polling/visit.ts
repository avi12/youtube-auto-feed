import { createCell } from "@/shared/reactivity/cell";
import { isOnSubscriptionsPage, isOnVideoPage } from "@/subscription-feed/utils/subscriptions-page";

// Where the viewer is. YouTube swaps pages without loading a document, so each arrival is a visit of its
// own: a monitor lives exactly as long as its visit, and a second visit to the same page starts afresh.

export enum PageKind {
  Feed = "feed",
  Video = "video",
  Other = "other"
}

export interface Visit {
  kind: PageKind;
  arrivedAt: number;
}

function pageKindFromLocation() {
  if (isOnSubscriptionsPage()) {
    return PageKind.Feed;
  }

  return isOnVideoPage() ? PageKind.Video : PageKind.Other;
}

function arrive() {
  return {
    kind: pageKindFromLocation(),
    arrivedAt: Date.now()
  };
}

export const visit = createCell<Visit>(arrive());
export const isTabVisible = createCell(!document.hidden);

// The address changes a moment before YouTube announces the navigation; until then the visit is already over
export function isVisitOver() {
  return pageKindFromLocation() !== visit.get().kind;
}

export function beginVisit() {
  visit.set(arrive());
}

export function trackVisits(signal: AbortSignal) {
  document.addEventListener("yt-navigate-finish", beginVisit, { signal });
  document.addEventListener("visibilitychange", () => isTabVisible.set(!document.hidden), { signal });
}
