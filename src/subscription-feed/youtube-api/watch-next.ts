// The video page's data source. /next is the call YouTube makes to build the page itself, so asking it
// again returns the same title, channel row, related list and end screen, only current. The watch page
// HTML is never refetched: that carries a player request, and repeating it soft-blocks the video.
//
// The related list follows what is on screen. A selected chip ("From <channel>", a topic) replaces the
// list with that chip's own feed, and scrolling appends pages to it, so the first page is the chip's
// feed when one is picked and further pages are walked until they cover as many pages as are shown.

import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";

import { isInnerTubeWatchNextResponse } from "./guards";
import { InnerTubeEndpoint, postInnerTube } from "./innertube-request";
import {
  currentVideoFromWatchNext,
  endScreenVideosFromWatchNext,
  relatedPageFromContinuation,
  relatedPageFromWatchNext
} from "./parse-watch-next";

const MAX_RELATED_PAGES = 4;

type PostWatchNextParams = Prettify<{
  payload: Record<string, string>;
  signal: AbortSignal;
}>;

async function postWatchNext({ payload, signal }: PostWatchNextParams) {
  const response = await postInnerTube({
    endpoint: InnerTubeEndpoint.Next,
    payload,
    signal
  });
  return isInnerTubeWatchNextResponse(response) ? response : null;
}

type FetchRelatedContinuationParams = Prettify<{
  token: string;
  signal: AbortSignal;
}>;

async function fetchRelatedContinuation({ token, signal }: FetchRelatedContinuationParams) {
  const response = await postWatchNext({
    payload: {
      continuation: token
    },
    signal
  });
  return response ? relatedPageFromContinuation(response) : null;
}

type FetchWatchNextParams = Prettify<{
  videoId: string;
  selectedChipToken: string | null;
  displayedRelatedCount: number;
  signal: AbortSignal;
}>;

export async function fetchWatchNext({
  videoId,
  selectedChipToken,
  displayedRelatedCount,
  signal
}: FetchWatchNextParams) {
  const [response, chipPage] = await Promise.all([
    postWatchNext({
      payload: {
        videoId
      },
      signal
    }),
    selectedChipToken
      ? fetchRelatedContinuation({
          token: selectedChipToken,
          signal
        })
      : null
  ]);
  if (!response) {
    return null;
  }

  const firstPage = selectedChipToken ? chipPage : relatedPageFromWatchNext(response);
  // Each draw of a page varies a little in length, so the pages on screen are counted in whole pages.
  const related: Prettify<VideoSnapshot>[] = [...(firstPage?.related ?? [])];
  const pageCount = Math.min(MAX_RELATED_PAGES, Math.round(displayedRelatedCount / Math.max(related.length, 1)));
  let continuationToken = firstPage?.continuationToken ?? null;
  for (let iPage = 1; iPage < pageCount && continuationToken; iPage++) {
    const page = await fetchRelatedContinuation({
      token: continuationToken,
      signal
    });
    related.push(...(page?.related ?? []));
    continuationToken = page?.continuationToken ?? null;
  }

  // An abort while pages were walked leaves the list short of what is on screen
  if (signal.aborted) {
    return null;
  }

  return {
    ...currentVideoFromWatchNext(response),
    related,
    endScreenVideos: endScreenVideosFromWatchNext(response)
  };
}

export type WatchNextSnapshot = NonNullable<Awaited<ReturnType<typeof fetchWatchNext>>>;
