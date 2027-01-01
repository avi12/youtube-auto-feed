import { nextFrame } from "@/subscription-feed/dom/animations";
import { avatarUrlFromContent, contentFromTile, thumbnailUrlFromContent } from "@/subscription-feed/dom/rich-item";
import { LOCKUP_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { thumbnailPictureKey } from "@/subscription-feed/utils/thumbnail-change";

import {
  NEW_THUMBNAIL_DECODE_CAP_FRAMES,
  THUMBNAIL_REASSERT_FRAMES_MAX,
  THUMBNAIL_STABLE_FRAMES
} from "./mirror-constants";
import { avatarImgInItem, awaitInsertedTiles, gridTiles, reflowZoneTiles, thumbnailImgsInItem } from "./mirror-tiles";

export function isImagePainted(elImg: HTMLImageElement) {
  return elImg.complete && elImg.naturalWidth > 0;
}

type PaintBackgroundParams = Prettify<{
  elTarget: HTMLElement;
  url: string;
}>;

export function paintBackground({ elTarget, url }: PaintBackgroundParams) {
  elTarget.style.backgroundImage = `url("${url}")`;
  elTarget.style.backgroundSize = "cover";
  elTarget.style.backgroundPosition = "center";
}

type AwaitImagesReadyParams = Prettify<{
  imageUrls: string[];
  signal: AbortSignal;
}>;

// A picture painted before it is decoded shows as a blank first: a new tile's while it still downloads, any
// tile's after the tab was hidden, when the browser lets go of decoded pictures. Decode them beforehand
// (capped) so the animation plays over real images.
export async function awaitImagesReady({ imageUrls, signal }: AwaitImagesReadyParams) {
  if (imageUrls.length === 0) {
    return;
  }

  let isReady = false;
  Promise.all(imageUrls.map(decodeImage))
    .finally(() => {
      isReady = true;
    })
    .catch(() => {});

  for (let iFrame = 0; iFrame < NEW_THUMBNAIL_DECODE_CAP_FRAMES; iFrame++) {
    if (isReady || signal.aborted) {
      return;
    }

    await nextFrame();
  }
}

function decodeImage(url: string) {
  const img = new Image();
  img.src = url;
  return img.decode().catch(() => {});
}

// The tile's image elements, each beside the URL its data says it should paint.
function tilePictures(elItem: HTMLElement) {
  const content = contentFromTile(elItem);
  if (!content) {
    return [];
  }

  const thumbnailUrl = thumbnailUrlFromContent(content);
  const pictures = thumbnailImgsInItem(elItem).map(elImg => ({
    elImg,
    url: thumbnailUrl
  }));
  const elAvatarImg = avatarImgInItem(elItem);
  if (elAvatarImg) {
    pictures.push({
      elImg: elAvatarImg,
      url: avatarUrlFromContent(content)
    });
  }

  return pictures.filter(picture => picture.url !== "");
}

function repaintStaleImages() {
  let correctionCount = 0;
  for (const { elImg, url } of gridTiles().flatMap(tilePictures)) {
    if (thumbnailPictureKey(elImg.src) !== thumbnailPictureKey(url)) {
      elImg.src = url;
      correctionCount++;
    }
  }
  return correctionCount;
}

type RepaintInsertedThumbnailsParams = Prettify<{
  newlyInsertedIds: Set<string>;
  signal: AbortSignal;
}>;

// May outlive the write it follows: each pass reads the tiles again and only points an image at the picture
// its own tile's data names.
export async function repaintInsertedThumbnails({ newlyInsertedIds, signal }: RepaintInsertedThumbnailsParams) {
  // Early passes must not run against a half-rendered grid.
  await awaitInsertedTiles({ newlyInsertedIds });

  let stableFrames = 0;
  for (let i = 0; i < THUMBNAIL_REASSERT_FRAMES_MAX && stableFrames < THUMBNAIL_STABLE_FRAMES; i++) {
    if (signal.aborted) {
      return;
    }

    stableFrames = repaintStaleImages() === 0 ? stableFrames + 1 : 0;
    await nextFrame();
  }
}

export function repaintAndCoverBlankImages() {
  repaintStaleImages();

  for (const { elImg, url } of reflowZoneTiles().flatMap(tilePictures)) {
    if (isImagePainted(elImg) || elImg.style.backgroundImage) {
      continue;
    }

    paintBackground({
      elTarget: elImg,
      url
    });
    elImg.addEventListener(
      "load",
      () => {
        elImg.style.background = "";
      },
      { once: true }
    );
  }
}

export function observeAndCoverBlankImages(elGrid: HTMLElement) {
  const elContents = elGrid.querySelector("#contents");
  if (!elContents) {
    return null;
  }

  const observer = new MutationObserver(repaintAndCoverBlankImages);
  // Avatars live inside lockup shadow roots, which a #contents subtree observer can't reach.
  const lockupShadowRoots = [...elContents.querySelectorAll(LOCKUP_SELECTOR)].flatMap(
    elLockup => elLockup.shadowRoot ?? []
  );
  for (const observedRoot of [elContents, ...lockupShadowRoots]) {
    observer.observe(observedRoot, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["src"]
    });
  }
  return observer;
}
