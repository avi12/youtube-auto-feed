import { nextFrame } from "@/subscription-feed/dom/animations";
import { avatarUrlFromContent, contentFromTile, thumbnailUrlFromContent } from "@/subscription-feed/dom/rich-item";

import {
  GRID_ITEM_SELECTOR,
  NEW_THUMBNAIL_DECODE_CAP_FRAMES,
  REBIND_FRAME_POLL_MAX,
  REBIND_MICROTASK_POLL_MAX,
  THUMBNAIL_REASSERT_FRAMES_MAX,
  THUMBNAIL_STABLE_FRAMES
} from "./mirror-constants";
import { avatarImgInItem, thumbnailImgsInItem } from "./mirror-elements";
import { areInsertedTilesPresent } from "./mirror-entrances";

function pathWithoutQuery(url: string) {
  return url.split("?")[0];
}

// On a slow connection a newly inserted tile would otherwise animate in blank because its thumbnail
// is still downloading. Decode the thumbnails into the browser cache first (capped) so the entrance
// plays over the real image and the cover overlay paints immediately.
export async function awaitNewThumbnailsReady(thumbnailUrls: Iterable<string>) {
  const urls = [...thumbnailUrls];
  if (urls.length === 0) {
    return;
  }

  let isReady = false;
  const decodes = urls.map(decodeThumbnail);
  Promise.all(decodes)
    .then(() => {
      isReady = true;
    })
    .catch(() => {
      isReady = true;
    });

  for (let iFrame = 0; iFrame < NEW_THUMBNAIL_DECODE_CAP_FRAMES && !isReady; iFrame++) {
    await nextFrame();
  }
}

function decodeThumbnail(url: string) {
  const img = new Image();
  img.src = url;
  return img.decode().catch(() => {});
}

function staleThumbnailImgs({ elItem, thumbnailUrl }: { elItem: HTMLElement; thumbnailUrl: string }) {
  return thumbnailImgsInItem(elItem).filter(elImg => pathWithoutQuery(elImg.src) !== pathWithoutQuery(thumbnailUrl));
}

export function repaintInlineThumbnails() {
  let correctionCount = 0;
  for (const elItem of document.querySelectorAll<HTMLElement>(GRID_ITEM_SELECTOR)) {
    const content = contentFromTile(elItem);
    if (!content) {
      continue;
    }

    const thumbnailUrl = thumbnailUrlFromContent(content);
    if (thumbnailUrl) {
      for (const elImg of staleThumbnailImgs({
        elItem,
        thumbnailUrl
      })) {
        elImg.src = thumbnailUrl;
        correctionCount++;
      }
    }

    const avatarUrl = avatarUrlFromContent(content);
    if (avatarUrl) {
      const elAvatarImg = avatarImgInItem(elItem);
      if (elAvatarImg && pathWithoutQuery(elAvatarImg.src) !== pathWithoutQuery(avatarUrl)) {
        elAvatarImg.src = avatarUrl;
        correctionCount++;
      }
    }
  }
  return correctionCount;
}

export async function repaintInsertedThumbnails(newlyInsertedIds: Set<string>) {
  // Polymer debounces dom-repeat rebind across microtasks then frames; wait for the new tiles to
  // exist before repainting so early passes do not run against a half-rendered grid.
  for (let i = 0; i < REBIND_MICROTASK_POLL_MAX && !areInsertedTilesPresent(newlyInsertedIds); i++) {
    await Promise.resolve();
  }
  for (let i = 0; i < REBIND_FRAME_POLL_MAX && !areInsertedTilesPresent(newlyInsertedIds); i++) {
    await nextFrame();
  }

  let stableFrames = 0;
  for (let i = 0; i < THUMBNAIL_REASSERT_FRAMES_MAX && stableFrames < THUMBNAIL_STABLE_FRAMES; i++) {
    const correctionCount = repaintInlineThumbnails();
    stableFrames = correctionCount === 0 ? stableFrames + 1 : 0;
    await nextFrame();
  }
}
