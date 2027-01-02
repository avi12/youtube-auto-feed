import { toHex } from "@/shared/hex";
import { isAnimationsEnabled } from "@/subscription-feed/settings-state";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { SnapshotPair } from "@/subscription-feed/types/video";
import { isThumbnailPictureChanged } from "@/subscription-feed/utils/thumbnail-change";
import { holdThumbnail } from "@/subscription-feed/utils/thumbnail-pace";

import { createPictureClaim } from "./picture-claim";
import { healedThumbnailUrl } from "./thumbnail-heal";

// Swapping a refreshed thumbnail picture in place. YouTube serves the replacement either under a new
// /vi/ path (a resolution upgrade or an edited custom thumbnail) or, for an A/B variant, under the
// unchanged URL. Either way the fresh picture is crossfaded in with a per-tile overlay so the change
// reads as a deliberate transition rather than a hard cut.

async function preloadImage(url: string) {
  const elPreloader = new Image();
  elPreloader.src = url;
  return elPreloader
    .decode()
    .then(() => true)
    .catch(() => false);
}

const faderByPicture = new WeakMap<HTMLElement, HTMLElement>();

type CreateFaderParams = Prettify<{
  elPicture: HTMLElement;
  outgoingBackgroundImage: string;
}>;

// The overlay holding the outgoing picture; it removes itself once faded out. A tile hidden mid-fade
// cancels the animation, which would otherwise start over with the old picture when the tile shows again.
function createFader({ elPicture, outgoingBackgroundImage }: CreateFaderParams) {
  faderByPicture.get(elPicture)?.remove();
  const elFader = document.createElement("div");
  faderByPicture.set(elPicture, elFader);
  elFader.className = "ytaf-thumbnail-fader";
  elFader.style.backgroundImage = outgoingBackgroundImage;
  for (const eventName of ["animationend", "animationcancel"]) {
    elFader.addEventListener(eventName, () => elFader.remove(), { once: true });
  }
  return elFader;
}

interface PictureSwap {
  src: string;
  /** Whether the element still shows the video the picture was wanted for; YouTube reuses tiles */
  isStillShown: () => boolean;
  /** The caller's place in line, when it took one before deciding whether to swap at all */
  claimPicture?: () => boolean;
}

async function isPaintableOnceDecoded({ src, isStillShown, claimPicture }: Required<PictureSwap>) {
  // Checked before each claim: a caller that is already outdated must not shut out the one that is current
  return isStillShown() && claimPicture() && (await preloadImage(src)) && isStillShown() && claimPicture();
}

// Crossfade the fresh picture in with a per-tile overlay rather than a document-level View Transition:
// only one View Transition runs document-wide, so several thumbnails changing in one pass would abort
// each other and hard-cut. The overlay holds the outgoing picture and fades out to reveal the fresh
// picture beneath, so every changed thumbnail crossfades independently. Decoding is awaited so a caller
// holding one-shot bytes can free them. Animations off (or no host/outgoing) falls back to an instant
// swap, preloaded first so the repaint lands already decoded and never flashes blank.
//
// The incoming picture is decoded on a detached image before the live <img> is touched. If it fails to
// decode the swap is abandoned with the tile still showing its current picture: painting an
// undecodable src would leave the tile blank after the fader lifts, and since nothing heals it the
// blank would persist. Returns whether the fresh picture was actually painted so the caller can leave
// the model on the old thumbnail and retry on the next poll.
type CrossfadeThumbnailParams = Prettify<PictureSwap & { elImg: HTMLImageElement }>;

export async function crossfadeThumbnail({
  elImg,
  src: requestedSrc,
  isStillShown,
  claimPicture = createPictureClaim(elImg)
}: CrossfadeThumbnailParams) {
  const src = healedThumbnailUrl(requestedSrc);
  const isPaintable = await isPaintableOnceDecoded({
    src,
    isStillShown,
    claimPicture
  });
  if (!isPaintable) {
    return false;
  }

  // YouTube may have painted it itself in the meantime.
  if (elImg.src === src) {
    return true;
  }

  const elHost = elImg.parentElement;
  const outgoingSrc = elImg.currentSrc || elImg.src;
  const isCrossfadable = isAnimationsEnabled() && !!elHost && !!outgoingSrc;
  if (isCrossfadable) {
    elHost.append(
      createFader({
        elPicture: elImg,
        outgoingBackgroundImage: `url("${outgoingSrc}")`
      })
    );
  }

  elImg.src = src;
  await elImg.decode().catch(() => undefined);
  return true;
}

export function isTileHovered(elItem: HTMLElement) {
  return elItem.matches(":hover");
}

// The player paints its own pictures (the poster before playback, the end-screen suggestions) as CSS
// backgrounds rather than <img>s. Same crossfade, with the fader placed first so the player's own
// overlays inside the picture (a duration stamp) stay above it.
type CrossfadeBackgroundImageParams = Prettify<PictureSwap & { elImage: HTMLElement }>;

export async function crossfadeBackgroundImage({
  elImage,
  src: requestedSrc,
  isStillShown,
  claimPicture = createPictureClaim(elImage)
}: CrossfadeBackgroundImageParams) {
  const src = healedThumbnailUrl(requestedSrc);
  const isPaintable = await isPaintableOnceDecoded({
    src,
    isStillShown,
    claimPicture
  });
  if (!isPaintable) {
    return false;
  }

  const outgoingBackgroundImage = elImage.style.backgroundImage;
  const isOutgoingAnimated = isAnimationsEnabled() && outgoingBackgroundImage;
  if (isOutgoingAnimated) {
    elImage.prepend(
      createFader({
        elPicture: elImage,
        outgoingBackgroundImage
      })
    );
  }

  elImage.style.backgroundImage = `url("${src}")`;
  return true;
}

type FetchThumbnailBytesParams = Prettify<{
  url: string;
  isForcedReload?: boolean;
  signal?: AbortSignal;
}>;

export async function fetchThumbnailBytes({ url, isForcedReload = false, signal }: FetchThumbnailBytesParams) {
  const response = await fetch(url, {
    cache: isForcedReload ? "reload" : "default",
    signal
  }).catch(() => null);
  if (!response?.ok) {
    return null;
  }

  return response.arrayBuffer().catch(() => null);
}

export async function hashBytes(buffer: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer).catch(() => null);
  return digest && toHex(digest);
}

type IsSamePictureParams = Prettify<{
  previousBuffer: ArrayBuffer | null;
  freshBuffer: ArrayBuffer;
}>;

// A picture that cannot be fetched or hashed counts as changed - crossfading into an identical picture is
// visually a no-op, while missing a real change leaves the picture stale.
async function isSamePicture({ previousBuffer, freshBuffer }: IsSamePictureParams) {
  const [previousHash, freshHash] = await Promise.all([
    previousBuffer && hashBytes(previousBuffer),
    hashBytes(freshBuffer)
  ]);
  return previousHash !== null && previousHash === freshHash;
}

// The bytes a thumbnail URL serves now, when they differ from the copy the browser cached (and painted).
// The cached copy is read first: a forced reload replaces it, so reading both at once could compare the
// fresh bytes with themselves.
type FetchChangedThumbnailBytesParams = Prettify<Required<Pick<FetchThumbnailBytesParams, "url" | "signal">>>;

export async function fetchChangedThumbnailBytes({ url, signal }: FetchChangedThumbnailBytesParams) {
  const previousBuffer = await fetchThumbnailBytes({
    url,
    signal
  });
  const freshBuffer = await fetchThumbnailBytes({
    url,
    isForcedReload: true,
    signal
  });
  if (!freshBuffer) {
    return null;
  }

  const isUnchanged = await isSamePicture({
    previousBuffer,
    freshBuffer
  });
  return isUnchanged ? null : freshBuffer;
}

// A changed path is certainly a new picture; a re-signed query on the same path may still serve the
// same one, so the bytes decide. Both fetches warm the browser cache, so the crossfade decodes instantly.
// Returns whether the fresh picture was crossfaded in.
type CrossfadeChangedThumbnailParams = Prettify<
  SnapshotPair & Pick<CrossfadeThumbnailParams, "elImg" | "isStillShown">
>;

export async function crossfadeChangedThumbnail({
  elImg,
  previous,
  fresh,
  isStillShown
}: CrossfadeChangedThumbnailParams) {
  const claimPicture = createPictureClaim(elImg);
  const isPictureCertainlyNew = isThumbnailPictureChanged({
    previous,
    fresh
  });
  if (!isPictureCertainlyNew) {
    const [previousBuffer, freshBuffer] = await Promise.all([
      fetchThumbnailBytes({ url: previous.thumbnailUrl }),
      fetchThumbnailBytes({ url: fresh.thumbnailUrl })
    ]);
    const isSwapNeeded =
      freshBuffer !== null &&
      !(await isSamePicture({
        previousBuffer,
        freshBuffer
      }));
    if (!isSwapNeeded) {
      return false;
    }
  }

  // Held from here rather than once painted, so a response arriving while it downloads cannot swap it again
  holdThumbnail(fresh.videoId);
  return crossfadeThumbnail({
    elImg,
    src: fresh.thumbnailUrl,
    isStillShown,
    claimPicture
  });
}
