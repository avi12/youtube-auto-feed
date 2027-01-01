import { isVideoElement } from "@/shared/dom-guards";
import { crossfadeBackgroundImage, fetchChangedThumbnailBytes } from "@/subscription-feed/dom/update/thumbnail";
import type { Prettify } from "@/subscription-feed/types/prettify";

// The player paints its pictures - the poster shown before playback starts, the suggestions on its end
// screen - as CSS backgrounds under URLs that never change when a creator replaces the thumbnail. So the
// bytes decide: a picture whose URL now serves something else is crossfaded to those bytes from a
// one-shot object URL, remembered against the real URL so the next check asks about that one again.

const PLAYER_SELECTOR = "#movie_player";
const CUED_THUMBNAIL_SELECTOR = ".ytp-cued-thumbnail-overlay-image";
const BACKGROUND_URL_PATTERN = /^url\("(.+)"\)$/;

export enum PlayerMode {
  Unstarted = "unstarted-mode",
  Cued = "cued-mode",
  Ended = "ended-mode"
}

interface PaintedBytes {
  sourceUrl: string;
  pictureRef: WeakRef<HTMLElement>;
}

const paintedBytesByObjectUrl = new Map<string, PaintedBytes>();

function backgroundUrl(elImage: HTMLElement | undefined) {
  return BACKGROUND_URL_PATTERN.exec(elImage?.style.backgroundImage ?? "")?.[1] ?? "";
}

// Frees the bytes of every picture that has been replaced since. The player puts a detached end screen
// back as it was, so a picture counts as gone only once it shows something else or no longer exists.
export function releaseReplacedPictures() {
  for (const [objectUrl, { pictureRef }] of paintedBytesByObjectUrl) {
    if (backgroundUrl(pictureRef.deref()) !== objectUrl) {
      paintedBytesByObjectUrl.delete(objectUrl);
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export function findPlayer() {
  return document.querySelector<HTMLElement>(PLAYER_SELECTOR);
}

export function isPlayerInMode(...modes: PlayerMode[]) {
  const elPlayer = findPlayer();
  return !!elPlayer && modes.some(mode => elPlayer.classList.contains(mode));
}

export function isMainPlayerVideo(target: EventTarget | null) {
  return isVideoElement(target) && !!target.closest(PLAYER_SELECTOR);
}

export function paintedBackgroundUrl(elImage: HTMLElement) {
  const painted = backgroundUrl(elImage);
  return paintedBytesByObjectUrl.get(painted)?.sourceUrl ?? painted;
}

type RefreshPlayerPictureParams = Prettify<{
  elImage: HTMLElement;
  signal: AbortSignal;
}>;

export async function refreshPlayerPicture({ elImage, signal }: RefreshPlayerPictureParams) {
  const url = paintedBackgroundUrl(elImage);
  const buffer = url
    ? await fetchChangedThumbnailBytes({
        url,
        signal
      })
    : null;
  if (!buffer || signal.aborted) {
    return;
  }

  const objectUrl = URL.createObjectURL(new Blob([buffer]));
  const isPainted = await crossfadeBackgroundImage({
    elImage,
    src: objectUrl,
    // The player moves the same elements on to the next video's pictures.
    isStillShown: () => !signal.aborted && paintedBackgroundUrl(elImage) === url
  });
  if (!isPainted) {
    URL.revokeObjectURL(objectUrl);
    return;
  }

  paintedBytesByObjectUrl.set(objectUrl, {
    sourceUrl: url,
    pictureRef: new WeakRef(elImage)
  });
}

// Before playback starts the player shows the video's thumbnail as its poster.
export async function refreshUnstartedPlayerThumbnail(signal: AbortSignal) {
  if (!isPlayerInMode(PlayerMode.Unstarted, PlayerMode.Cued)) {
    return;
  }

  const elImage = findPlayer()?.querySelector<HTMLElement>(CUED_THUMBNAIL_SELECTOR);
  if (elImage?.checkVisibility()) {
    await refreshPlayerPicture({
      elImage,
      signal
    });
  }
}
