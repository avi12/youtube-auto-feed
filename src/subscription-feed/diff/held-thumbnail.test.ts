import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { LockupContentType } from "@/subscription-feed/types/innertube-lockup";
import { VideoStatus } from "@/subscription-feed/types/video";
import { holdThumbnail, THUMBNAIL_WATCH_INTERVAL_MS } from "@/subscription-feed/utils/thumbnail-pace";

import { withHeldThumbnail } from "./held-thumbnail";

const VIDEO_ID = "abcdefghijk";
const FIRST_VARIANT = `https://i.ytimg.com/vi/${VIDEO_ID}/hq720_custom_2.jpg?sqp=first`;
const SECOND_VARIANT = `https://i.ytimg.com/vi/${VIDEO_ID}/hq720_custom_3.jpg?sqp=second`;

function snapshotWith({ url, status = VideoStatus.Video }: { url: string; status?: VideoStatus }) {
  return {
    videoId: VIDEO_ID,
    title: "Title",
    thumbnailUrl: url,
    status,
    viewCountText: "",
    publishedTimeText: "",
    metadataParts: [],
    isChannelLive: false,
    watchProgressPercent: null,
    rawRenderer: {
      contentId: VIDEO_ID,
      contentType: LockupContentType.Shorts,
      contentImage: {
        thumbnailViewModel: {
          image: {
            sources: [{ url }]
          }
        }
      }
    }
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  holdThumbnail(VIDEO_ID);
});

afterEach(() => {
  vi.useRealTimers();
});

test("responses alternating between two test thumbnails change nothing within the interval", () => {
  const shown = snapshotWith({ url: FIRST_VARIANT });
  const held = withHeldThumbnail({
    previous: shown,
    fresh: {
      ...snapshotWith({ url: SECOND_VARIANT }),
      title: "New title"
    }
  });
  expect(held.thumbnailUrl).toBe(FIRST_VARIANT);
  expect(held.rawRenderer).toEqual(shown.rawRenderer);
  expect(held.title).toBe("New title");
});

test("a new thumbnail is taken once the interval is over", () => {
  vi.advanceTimersByTime(THUMBNAIL_WATCH_INTERVAL_MS);
  const fresh = snapshotWith({ url: SECOND_VARIANT });
  expect(
    withHeldThumbnail({
      previous: snapshotWith({ url: FIRST_VARIANT }),
      fresh
    })
  ).toBe(fresh);
});

test("a video going live gets its new thumbnail at once", () => {
  const fresh = snapshotWith({
    url: SECOND_VARIANT,
    status: VideoStatus.Live
  });
  expect(
    withHeldThumbnail({
      previous: snapshotWith({
        url: FIRST_VARIANT,
        status: VideoStatus.Upcoming
      }),
      fresh
    })
  ).toBe(fresh);
});
