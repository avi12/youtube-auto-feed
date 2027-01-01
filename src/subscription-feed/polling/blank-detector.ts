import { startPoller } from "@/shared/reactivity/poller";
import { isInViewport } from "@/subscription-feed/dom/animations";
import { contentFromTile, thumbnailUrlFromContent } from "@/subscription-feed/dom/rich-item";
import { GRID_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import { findThumbnailImg } from "@/subscription-feed/dom/update/thumbnail-locate";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

// Dev-only watchdog for the "updated thumbnail flashes blank" report. Every scan it inspects each
// in-viewport tile: a painted <img> that has gone empty or decodes to zero width is blank. A blank
// that clears within one scan is logged as transient; a blank that persists past the report delay is
// logged once with the video id, both URLs, and the painted src so the offending picture can be
// inspected directly rather than inferred. Strips from store builds with the rest of the dev bridge.

const BLANK_SCAN_INTERVAL_MS = 2 * 1000;
const PERSISTENT_BLANK_REPORT_MS = 4 * 1000;

interface BlankTile {
  dataUrl: string;
  paintedSrc: string;
}

interface BlankEvent {
  tile: BlankTile;
  blankSince: number;
  isReported: boolean;
}

interface BlankReportEntry extends BlankTile {
  videoId: string;
  durationMs: number;
  isPersistent: boolean;
}

const blankByVideoId = new Map<string, BlankEvent>();
const reportLog: BlankReportEntry[] = [];

export function readTilePicture(elItem: HTMLElement) {
  const elImg = findThumbnailImg(elItem);
  const content = contentFromTile(elItem);
  return {
    elImg,
    dataUrl: content ? thumbnailUrlFromContent(content) : "",
    paintedSrc: elImg?.getAttribute("src") ?? null
  };
}

function collectBlankTiles() {
  const blankTiles = new Map<string, BlankTile>();
  for (const elItem of document.querySelectorAll<HTMLElement>(GRID_ITEM_SELECTOR)) {
    if (!isInViewport(elItem)) {
      continue;
    }

    const videoId = videoIdFromElement(elItem);
    const { elImg, dataUrl, paintedSrc } = readTilePicture(elItem);
    const isBlank = !!elImg && (!paintedSrc || (elImg.complete && elImg.naturalWidth === 0));
    if (videoId && isBlank) {
      blankTiles.set(videoId, {
        dataUrl,
        paintedSrc: paintedSrc ?? ""
      });
    }
  }
  return blankTiles;
}

function recordEntry(entry: BlankReportEntry) {
  reportLog.push(entry);
  const tag = entry.isPersistent ? "PERSISTENT" : "transient";
  console.warn(`[ytaf blank-detector] ${tag} blank on ${entry.videoId} for ${entry.durationMs}ms`, entry);
}

function scanForBlankThumbnails() {
  const now = performance.now();
  const blankTiles = collectBlankTiles();
  for (const [videoId, tile] of blankTiles) {
    if (!blankByVideoId.has(videoId)) {
      blankByVideoId.set(videoId, {
        tile,
        blankSince: now,
        isReported: false
      });
    }
  }

  for (const [videoId, event] of blankByVideoId) {
    const isPersistent = blankTiles.has(videoId);
    if (!isPersistent) {
      blankByVideoId.delete(videoId);
    }

    const isReportDue = !isPersistent || now - event.blankSince >= PERSISTENT_BLANK_REPORT_MS;
    if (isReportDue && !event.isReported) {
      event.isReported = true;
      recordEntry({
        ...(blankTiles.get(videoId) ?? event.tile),
        videoId,
        durationMs: Math.round(now - event.blankSince),
        isPersistent
      });
    }
  }
}

export function startBlankThumbnailDetector(signal: AbortSignal) {
  startPoller({
    intervalMs: BLANK_SCAN_INTERVAL_MS,
    firstDelayMs: BLANK_SCAN_INTERVAL_MS,
    signal,
    async run() {
      scanForBlankThumbnails();
    }
  });
  return () => [...reportLog];
}
