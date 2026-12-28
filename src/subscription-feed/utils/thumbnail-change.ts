import type { Prettify } from "@/subscription-feed/types/prettify";
import { type VideoSnapshot, VideoStatus } from "@/subscription-feed/types/video";

// A thumbnail's picture identity is its origin and path; the query is only a signed crop/size token
// (sqp/rs) that YouTube re-rotates every few minutes for an unchanged picture. A real edit changes the
// path instead (a new custom thumbnail bumps the hq720_custom_N filename). Comparing by this key keeps
// signature rotations from flashing a crossfade into the same picture; the byte-hash content watch is
// the backstop for a genuine same-path edit.
export function thumbnailPictureKey(url: string) {
  return url.split("?")[0];
}

type ThumbnailPair = Prettify<{
  previous: Pick<VideoSnapshot, "thumbnailUrl">;
  fresh: Pick<VideoSnapshot, "thumbnailUrl" | "status">;
}>;

// Any difference counts, a fresh signed query included: that is how YouTube delivers a swapped picture
// (e.g. a rotated Test & Compare variant). Feed URLs are otherwise stable across polls. An empty fresh URL
// is a transient parse gap, not an edit; swapping to it would blank the tile until the next poll.
export function isThumbnailUrlChanged({ previous, fresh }: ThumbnailPair) {
  return fresh.thumbnailUrl !== "" && previous.thumbnailUrl !== fresh.thumbnailUrl;
}

// Whether the URL alone proves a new picture. When only the query of a settled video's URL changed it does
// not, so callers byte-compare before crossfading. Live and upcoming thumbnails are volatile - a stream
// re-captures its preview frame and a countdown card gets redrawn, both under the same path with only a
// fresh sqp - so there every new URL is a new picture.
export function isThumbnailPictureChanged(pair: ThumbnailPair) {
  const { previous, fresh } = pair;
  const isVolatile = fresh.status === VideoStatus.Live || fresh.status === VideoStatus.Upcoming;
  return (
    isThumbnailUrlChanged(pair) &&
    (isVolatile || thumbnailPictureKey(previous.thumbnailUrl) !== thumbnailPictureKey(fresh.thumbnailUrl))
  );
}
