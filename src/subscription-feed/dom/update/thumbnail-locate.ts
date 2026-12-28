import type { Prettify } from "@/subscription-feed/types/prettify";

// Locating the thumbnail <img> across shadow-DOM lockups and legacy markup.

const THUMBNAIL_VIEW_MODEL_TAG = "yt-thumbnail-view-model";

type FindImgInYtImagesParams = Prettify<{
  root: ShadowRoot | HTMLElement;
  selector: string;
}>;

function findImgInYtImages({ root, selector }: FindImgInYtImagesParams) {
  for (const elYtImage of root.querySelectorAll<HTMLElement>(selector)) {
    const elImg =
      elYtImage.shadowRoot?.querySelector<HTMLImageElement>("img") ?? elYtImage.querySelector<HTMLImageElement>("img");
    if (elImg) {
      return elImg;
    }
  }
  return null;
}

export function findThumbnailImg(elLockup: HTMLElement) {
  const root: ShadowRoot | HTMLElement = elLockup.shadowRoot ?? elLockup;
  // Prefer yt-thumbnail-view-model's <img> over a bare yt-image (channel avatar or lazy slot
  // left mid-rebind) - writing src to a non-visible yt-image leaves the tile showing the wrong image.
  const elThumbnailViewModelImg = root.querySelector<HTMLImageElement>("yt-thumbnail-view-model img");
  if (elThumbnailViewModelImg) {
    return elThumbnailViewModelImg;
  }

  return findImgInYtImages({
    root,
    selector: "yt-image"
  });
}

export function findThumbnailImgInItem(elItem: HTMLElement) {
  const elLockup = elItem.querySelector<HTMLElement>("yt-lockup-view-model");
  if (elLockup) {
    const elImg = findThumbnailImg(elLockup);
    if (elImg) {
      return elImg;
    }
  }

  // A shorts lockup nests its <img> in a bare yt-thumbnail-view-model with no lockup or
  // ytd-thumbnail wrapper.
  const elThumbnailViewModelImg = elItem.querySelector<HTMLImageElement>(`${THUMBNAIL_VIEW_MODEL_TAG} img`);
  if (elThumbnailViewModelImg) {
    return elThumbnailViewModelImg;
  }

  return findImgInYtImages({
    root: elItem,
    selector: "ytd-thumbnail yt-image"
  });
}
