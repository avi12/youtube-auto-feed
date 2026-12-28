import { LOCKUP_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";

// Locating the thumbnail <img> across shadow-DOM lockups and legacy markup.

type FindImgParams = Prettify<{
  root: ShadowRoot | HTMLElement;
  ytImageSelector: string;
}>;

function findImg({ root, ytImageSelector }: FindImgParams) {
  // Prefer yt-thumbnail-view-model's <img> (a shorts lockup has nothing else) over a bare yt-image, which
  // may be a channel avatar or a lazy slot left mid-rebind - writing src to a non-visible yt-image leaves
  // the tile showing the wrong image.
  const elThumbnailViewModelImg = root.querySelector<HTMLImageElement>("yt-thumbnail-view-model img");
  if (elThumbnailViewModelImg) {
    return elThumbnailViewModelImg;
  }

  for (const elYtImage of root.querySelectorAll<HTMLElement>(ytImageSelector)) {
    const elImg = elYtImage.shadowRoot?.querySelector("img") ?? elYtImage.querySelector("img");
    if (elImg) {
      return elImg;
    }
  }
  return null;
}

// Takes a feed tile, or a lockup that stands on its own.
export function findThumbnailImg(elTile: HTMLElement) {
  const elLockup = elTile.matches(LOCKUP_SELECTOR) ? elTile : elTile.querySelector<HTMLElement>(LOCKUP_SELECTOR);
  const elLockupImg =
    elLockup &&
    findImg({
      root: elLockup.shadowRoot ?? elLockup,
      ytImageSelector: "yt-image"
    });
  return (
    elLockupImg ??
    findImg({
      root: elTile,
      ytImageSelector: "ytd-thumbnail yt-image"
    })
  );
}
