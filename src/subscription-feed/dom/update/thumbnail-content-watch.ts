import { isInViewport } from "@/subscription-feed/dom/animations";
import { contentFromTile, thumbnailUrlFromContent } from "@/subscription-feed/dom/rich-item";
import { GRID_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { crossfadeThumbnail, fetchThumbnailBytes, hashBytes } from "./thumbnail";
import { repointDeadThumbnail } from "./thumbnail-heal";
import { findThumbnailImg } from "./thumbnail-locate";

// A creator's A/B-tested thumbnails share one feed URL; YouTube swaps which variant that URL serves
// without changing the URL string, so the URL diff never fires and the painted <img> keeps the old
// variant until a reload. This watch re-fetches each visible thumbnail's own URL, hashes the bytes,
// and dissolves in the fresh variant whenever the served picture changed. Hashes are keyed by URL,
// not video id: one video can appear in two bands at once (inline Latest plus a shelf) with two
// differently-sized thumbnail URLs, and a video-id key would make those tiles overwrite each other's
// hash every tick and dissolve forever on a picture that never changed. The fetch rides the
// browser's own image cache (the thumbnail is `max-age=300`), which has lapsed by the next interval,
// so YouTube serves its current variant and the byte hash diverges if the picture changed.
// The painted <img> already holds that exact URL, so the fresh variant is dissolved from the bytes
// just fetched (a one-shot object URL) rather than re-requesting the same URL, which would not reload.
// The <img> is then repointed back at its cached URL so it never lingers on the revoked blob.
// Every step waits for the network, so a tile is checked again before it is painted: by then it may show
// another video, or the same one under a new URL.

export const THUMBNAIL_WATCH_INTERVAL_MS = 10 * 60 * 1000;

interface VisibleThumbnail {
  elItem: HTMLElement;
  elImg: HTMLImageElement;
  url: string;
}

function readThumbnail(elItem: HTMLElement) {
  const content = contentFromTile(elItem);
  return {
    elItem,
    elImg: findThumbnailImg(elItem),
    url: content ? thumbnailUrlFromContent(content) : ""
  };
}

function isStillShown({ elItem, elImg, url }: VisibleThumbnail) {
  const current = readThumbnail(elItem);
  return current.elImg === elImg && current.url === url;
}

type SwapToBytesParams = Prettify<
  VisibleThumbnail & {
    buffer: ArrayBuffer;
    signal: AbortSignal;
  }
>;

// Returns whether the picture was painted.
async function swapToBytes({ elItem, elImg, buffer, url, signal }: SwapToBytesParams) {
  const objectUrl = URL.createObjectURL(new Blob([buffer]));
  const isPainted = await crossfadeThumbnail({
    elImg,
    src: objectUrl,
    isStillShown: () =>
      !signal.aborted &&
      isStillShown({
        elItem,
        elImg,
        url
      })
  });
  // The crossfade revealed the fresh bytes from a one-shot blob; repoint the <img> at its own cached
  // URL - the fetch above stored these exact bytes in the browser image cache - so a later lazy
  // re-decode or memory eviction reloads a valid picture. Left on the revoked blob it would reload to
  // nothing, blanking the tile until the next poll healed it and flickering it back and forth. An <img>
  // that no longer holds the blob has been given another picture since, which stays.
  if (elImg.src === objectUrl) {
    elImg.src = url;
    await elImg.decode().catch(() => undefined);
  }

  URL.revokeObjectURL(objectUrl);
  return isPainted;
}

function collectVisibleThumbnails() {
  const visible: VisibleThumbnail[] = [];
  for (const elItem of document.querySelectorAll<HTMLElement>(GRID_ITEM_SELECTOR)) {
    if (!isInViewport(elItem)) {
      continue;
    }

    const { elImg, url } = readThumbnail(elItem);
    if (elImg && url) {
      visible.push({
        elItem,
        elImg,
        url
      });
    }
  }
  return visible;
}

// A just-uploaded video serves a tiny placeholder at its hq720 URL until processing finishes, then the
// real picture under the same URL. The painted <img> keeps the stale placeholder decode - an <img> never
// refetches itself and the path-keyed diff treats the URL as unchanged - so it renders far smaller than
// its tile. That upscaling is the signal to force a fresh fetch past the cache and swap the real picture
// in once it has grown, or to give up on a custom variant that has stopped serving altogether.
const PLACEHOLDER_UPSCALE_FACTOR = 2;

function isPlaceholderThumbnail(elImg: HTMLImageElement) {
  return elImg.naturalWidth > 0 && elImg.naturalWidth * PLACEHOLDER_UPSCALE_FACTOR < elImg.clientWidth;
}

async function decodedWidth(buffer: ArrayBuffer) {
  const bitmap = await createImageBitmap(new Blob([buffer])).catch(() => null);
  if (!bitmap) {
    return 0;
  }

  const { width } = bitmap;
  bitmap.close();
  return width;
}

type CheckThumbnailParams = Prettify<{
  visible: VisibleThumbnail;
  signal: AbortSignal;
}>;

async function healPlaceholderThumbnail({ visible, signal }: CheckThumbnailParams) {
  const { elImg, url } = visible;
  const buffer = await fetchThumbnailBytes({
    url,
    isForcedReload: true,
    signal
  });
  // A reused <img> holds another video's picture by now, which must not be marked as dead.
  const isCheckStillWanted = !signal.aborted && isStillShown(visible);
  if (!isCheckStillWanted) {
    return;
  }

  // The URL stopped serving rather than still being processed, so no amount of re-fetching will grow
  // this picture: fall back to the standard path and stop asking for the dead one.
  if (!buffer) {
    repointDeadThumbnail(elImg);
    return;
  }

  if ((await decodedWidth(buffer)) <= elImg.naturalWidth) {
    return;
  }

  await swapToBytes({
    ...visible,
    buffer,
    signal
  });
}

type ReconcileVisibleThumbnailsParams = Prettify<{
  contentHashes: Map<string, string>;
  signal: AbortSignal;
}>;

type SwapChangedVariantParams = Prettify<CheckThumbnailParams & ReconcileVisibleThumbnailsParams>;

// The hash stands for what the tile shows, so a changed one is kept only once its picture is painted; the
// next check tries again otherwise.
async function swapChangedVariant({ visible, contentHashes, signal }: SwapChangedVariantParams) {
  const { url } = visible;
  const buffer = await fetchThumbnailBytes({
    url,
    signal
  });
  const hash = buffer && (await hashBytes(buffer));
  const isCheckStillWanted = !signal.aborted && isStillShown(visible);
  if (!buffer || !hash || !isCheckStillWanted) {
    return;
  }

  const previousHash = contentHashes.get(url);
  const isServedVariantChanged = previousHash !== undefined && previousHash !== hash;
  const isShowingHashed =
    !isServedVariantChanged ||
    (await swapToBytes({
      ...visible,
      buffer,
      signal
    }));
  if (isShowingHashed) {
    contentHashes.set(url, hash);
  }
}

let runningSignal: AbortSignal | null = null;

// One check at a time; only one whose page visit has ended may still be winding down beside it.
export async function reconcileVisibleThumbnails({ contentHashes, signal }: ReconcileVisibleThumbnailsParams) {
  const isAlreadyRunning = runningSignal !== null && !runningSignal.aborted;
  if (isAlreadyRunning) {
    return;
  }

  runningSignal = signal;
  try {
    await checkVisibleThumbnails({
      contentHashes,
      signal
    });
  } finally {
    if (runningSignal === signal) {
      runningSignal = null;
    }
  }
}

async function checkVisibleThumbnails({ contentHashes, signal }: ReconcileVisibleThumbnailsParams) {
  for (const visible of collectVisibleThumbnails()) {
    if (signal.aborted) {
      return;
    }

    if (isPlaceholderThumbnail(visible.elImg)) {
      await healPlaceholderThumbnail({
        visible,
        signal
      });
      continue;
    }

    await swapChangedVariant({
      visible,
      contentHashes,
      signal
    });
  }
}
