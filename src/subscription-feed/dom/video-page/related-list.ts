import { withHeldThumbnail } from "@/subscription-feed/diff/held-thumbnail";
import { hasMetadataChange, withStickyWatchProgress } from "@/subscription-feed/diff/metadata-diff";
import { isSwapHeldOffByHover, patchLockup } from "@/subscription-feed/dom/update/apply-targeted";
import { mutateLockupViewModelInPlace } from "@/subscription-feed/dom/update/lockup-mutate-in-place";
import { collectLockupTextElements } from "@/subscription-feed/dom/update/text-fields";
import { findThumbnailImg } from "@/subscription-feed/dom/update/thumbnail-locate";
import { lockupWithWatchProgress } from "@/subscription-feed/dom/update/watch-progress";
import type { LockupViewModel, RelatedChipData } from "@/subscription-feed/types/innertube";
import type { PolymerElement } from "@/subscription-feed/types/polymer";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { SnapshotPair, VideoSnapshot } from "@/subscription-feed/types/video";
import { writeElementData } from "@/subscription-feed/utils/element-data";
import { isPolymerElement } from "@/subscription-feed/utils/polymer";
import { isThumbnailUrlChanged } from "@/subscription-feed/utils/thumbnail-change";
import { videoIdFromLockup, videoIdFromWatchHref } from "@/subscription-feed/utils/video-id";
import { isLockupViewModel, isRelatedChipData, isRelatedSectionData } from "@/subscription-feed/youtube-api/guards";
import { parseLockupViewModel } from "@/subscription-feed/youtube-api/parse-lockup";

// The related list beside (or below) the player. It is an item section whose model holds one lockup
// per video, rendered as bare yt-lockup-view-model elements with no data of their own, so a tile is
// paired with its model by the video its link opens. Mixes and playlists link with a list id and are
// left alone - they are not videos. A changed tile is patched in place exactly like a feed tile (text
// pulses, thumbnail crossfades) and its model lockup is updated to match, so YouTube re-rendering the
// list later paints the same current values.

export const RELATED_RESULTS_SELECTOR = "ytd-watch-next-secondary-results-renderer";
const RELATED_SECTION_SELECTOR = `${RELATED_RESULTS_SELECTOR} ytd-item-section-renderer`;
const RELATED_LOCKUP_SELECTOR = ":scope > #contents > yt-lockup-view-model";
const CHIP_SELECTOR = `${RELATED_RESULTS_SELECTOR} yt-chip-cloud-chip-renderer`;
const SELECTED_CHIP_ATTRIBUTE = "selected";
const WATCH_LINK_SELECTOR = "a[href*='/watch?']";

interface RelatedTile {
  elSection: PolymerElement;
  elLockup: HTMLElement;
  lockup: LockupViewModel;
}

export function videoIdFromRelatedLockup(elLockup: Element) {
  return videoIdFromWatchHref(elLockup.querySelector<HTMLAnchorElement>(WATCH_LINK_SELECTOR)?.href);
}

export function relatedLockupElements(elSection: Element) {
  return [...elSection.querySelectorAll<HTMLElement>(RELATED_LOCKUP_SELECTOR)];
}

export function relatedSections() {
  return [...document.querySelectorAll(RELATED_SECTION_SELECTOR)].filter(isPolymerElement);
}

// The live model, read through the guard rather than a parse: the lockups are mutated in place.
export function relatedSectionContents(elSection: PolymerElement) {
  return isRelatedSectionData(elSection.data) ? (elSection.data.contents ?? []) : [];
}

function modelLockupsByVideoId(elSection: PolymerElement) {
  const lockups = new Map<string, LockupViewModel>();
  for (const { lockupViewModel } of relatedSectionContents(elSection)) {
    if (!isLockupViewModel(lockupViewModel)) {
      continue;
    }

    const videoId = videoIdFromLockup(lockupViewModel);
    if (videoId) {
      lockups.set(videoId, lockupViewModel);
    }
  }
  return lockups;
}

export function readRelatedTiles() {
  const tiles = new Map<string, RelatedTile>();
  for (const elSection of relatedSections()) {
    const lockups = modelLockupsByVideoId(elSection);
    for (const elLockup of relatedLockupElements(elSection)) {
      const videoId = videoIdFromRelatedLockup(elLockup);
      const lockup = videoId ? lockups.get(videoId) : undefined;
      if (videoId && lockup) {
        tiles.set(videoId, {
          elSection,
          elLockup,
          lockup
        });
      }
    }
  }
  return tiles;
}

function isRelatedChip(element: Element): element is PolymerElement<RelatedChipData> {
  return isPolymerElement(element) && isRelatedChipData(element.data);
}

export function relatedChips() {
  return [...document.querySelectorAll(CHIP_SELECTOR)].filter(isRelatedChip);
}

// "All" restores the list the page loaded with and carries no token; any other chip names its own feed.
export function selectedRelatedChipToken() {
  const elChip = relatedChips().find(elCandidate => elCandidate.hasAttribute(SELECTED_CHIP_ATTRIBUTE));
  return elChip?.data.navigationEndpoint?.continuationCommand?.token ?? null;
}

type ApplyRelatedTileUpdateParams = Prettify<
  RelatedTile &
    SnapshotPair & {
      incoming: Prettify<LockupViewModel>;
    }
>;

async function applyRelatedTileUpdate(update: ApplyRelatedTileUpdateParams) {
  const { elLockup, lockup, fresh, incoming } = update;
  await patchLockup({
    ...update,
    elImg: isThumbnailUrlChanged(update) ? findThumbnailImg(elLockup) : null,
    refs: collectLockupTextElements(elLockup),
    // The model already holds the fresh picture, so it is painted even if the tab was hidden meanwhile: no
    // later refresh would see a difference
    isStillShown: () => videoIdFromRelatedLockup(elLockup) === fresh.videoId,
    mutateModel(isContentImagePreserved) {
      mutateLockupViewModelInPlace({
        existing: lockup,
        incoming: lockupWithWatchProgress({
          lockup: incoming,
          percent: fresh.watchProgressPercent
        }),
        isContentImagePreserved
      });
    },
    repaint() {
      writeElementData({
        element: elLockup,
        data: {
          ...lockup
        }
      });
    }
  });
}

// A hovered tile is playing its inline preview; its update waits for the pointer to leave, and the next
// poll still sees the change because the model was left untouched. Text and model are current on return;
// the promises settle once the pictures have been crossfaded in.
export function applyRelatedUpdates(freshSnapshots: Prettify<VideoSnapshot>[]) {
  const tiles = readRelatedTiles();
  const updates: Promise<void>[] = [];
  for (const rawFresh of freshSnapshots) {
    const tile = tiles.get(rawFresh.videoId);
    if (!tile) {
      continue;
    }

    const previous = parseLockupViewModel(tile.lockup);
    if (!previous) {
      continue;
    }

    const fresh = withStickyWatchProgress({
      fresh: withHeldThumbnail({
        previous,
        fresh: rawFresh
      }),
      previous
    });
    const incoming = fresh.rawRenderer;
    const isUpdatable =
      isLockupViewModel(incoming) &&
      hasMetadataChange({
        previous,
        fresh
      }) &&
      !isSwapHeldOffByHover({
        elItem: tile.elLockup,
        fresh,
        previous
      });
    if (!isUpdatable) {
      continue;
    }

    updates.push(
      applyRelatedTileUpdate({
        ...tile,
        previous,
        fresh,
        incoming
      })
    );
  }
  return updates;
}
