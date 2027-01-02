// A creator testing several thumbnails has YouTube draw one of them anew for every response, under a path of
// its own (hq720_custom_2.jpg, then hq720_custom_3.jpg), as observed on Home and captured 2027-01-02. Following
// each response would flicker the tile between them on every poll, so a video keeps its picture for a whole
// interval, whatever the responses in between say.

/** How long a video keeps its picture, and how often the bytes behind an unchanged URL are checked */
export const THUMBNAIL_WATCH_INTERVAL_MS = 10 * 60 * 1000;

const pictureHeldSince = new Map<string, number>();

// The first time a video is asked about starts its interval: the page has just painted its picture.
export function isThumbnailSwapDue(videoId: string) {
  const heldSince = pictureHeldSince.get(videoId);
  if (heldSince === undefined) {
    holdThumbnail(videoId);
    return false;
  }

  return Date.now() - heldSince >= THUMBNAIL_WATCH_INTERVAL_MS;
}

export function holdThumbnail(videoId: string) {
  pictureHeldSince.set(videoId, Date.now());
}
