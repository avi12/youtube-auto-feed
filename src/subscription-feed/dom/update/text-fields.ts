import { CHANNEL_TRAILER_SELECTOR, SHORTS_LOCKUP_SELECTOR } from "@/subscription-feed/dom/selectors";
import type { Prettify } from "@/subscription-feed/types/prettify";
import type { VideoSnapshot } from "@/subscription-feed/types/video";

import { setAttributeIfChanged } from "./dissolve";

// In-place text edits. `changing*` returns the elements whose text is out of date, so the dissolve wrapper
// knows what to animate; `apply*` writes exactly those. A lockup tile is read into refs once; every other
// tile (shorts, legacy videoRenderer, channel trailer) is read again when it is written, since it may have
// re-rendered while its thumbnail was loading.

const LOCKUP_TITLE_SELECTOR = ".ytLockupMetadataViewModelTitle span.ytAttributedStringHost";
const LOCKUP_HEADING_SELECTOR = ".ytLockupMetadataViewModelHeadingReset";
const LOCKUP_TITLE_LINK_SELECTOR = "a.ytLockupMetadataViewModelTitle";
const LOCKUP_METADATA_PART_SELECTOR =
  "yt-lockup-metadata-view-model .ytContentMetadataViewModelMetadataRow > span.ytContentMetadataViewModelMetadataText";

const SHORTS_TITLE_SELECTOR = ".shortsLockupViewModelHostMetadataTitle .ytAttributedStringHost";
const SHORTS_TITLE_LINK_SELECTOR = "a.shortsLockupViewModelHostOutsideMetadataEndpoint";
const SHORTS_SUBHEAD_SELECTOR = ".shortsLockupViewModelHostOutsideMetadataSubhead .ytAttributedStringHost";

const LEGACY_TITLE_SELECTOR = "#video-title yt-formatted-string, #video-title-link yt-formatted-string, #video-title";
const LEGACY_METADATA_SELECTOR = "#metadata-line > span.inline-metadata-item";

const TRAILER_TITLE_SELECTOR = "#title";
const TRAILER_METADATA_SELECTOR = "ytd-video-meta-block span.inline-metadata-item";

interface TextTarget {
  elAnimated: HTMLElement | null | undefined;
  // Where the text sits, when that is not the animated element itself.
  elText?: Element;
  text: string;
}

function staleTexts(targets: TextTarget[]) {
  return targets.flatMap(({ elAnimated, elText = elAnimated ?? undefined, text }) => {
    const isStale = !!elAnimated && !!elText && elText.textContent !== text;
    return isStale
      ? [
          {
            elAnimated,
            elText,
            text
          }
        ]
      : [];
  });
}

function writeTexts(targets: TextTarget[]) {
  for (const { elText, text } of staleTexts(targets)) {
    elText.textContent = text;
  }
}

function changingElements(targets: TextTarget[]) {
  return staleTexts(targets).map(({ elAnimated }) => elAnimated);
}

interface TitleTargetParams {
  elTitle: HTMLElement | null;
  title: string;
}

// An empty title is a parse gap, never an edit, so it is never written.
function titleTarget({ elTitle, title }: Prettify<TitleTargetParams>) {
  return {
    elAnimated: title === "" ? null : elTitle,
    text: title
  };
}

interface ItemTextChange {
  elItem: HTMLElement;
  fresh: VideoSnapshot;
}

export function isShortsTile(elItem: HTMLElement) {
  return elItem.querySelector(SHORTS_LOCKUP_SELECTOR) !== null;
}

function itemTextTargets({ elItem, fresh }: Prettify<ItemTextChange>) {
  const { title, viewCountText, publishedTimeText } = fresh;
  if (isShortsTile(elItem)) {
    return [
      titleTarget({
        elTitle: elItem.querySelector(SHORTS_TITLE_SELECTOR),
        title
      }),
      {
        elAnimated: elItem.querySelector<HTMLElement>(SHORTS_SUBHEAD_SELECTOR),
        text: viewCountText
      }
    ];
  }

  const isTrailer = elItem.matches(CHANNEL_TRAILER_SELECTOR);
  const [elViews, elPublished] = elItem.querySelectorAll<HTMLElement>(
    isTrailer ? TRAILER_METADATA_SELECTOR : LEGACY_METADATA_SELECTOR
  );
  const targets = [
    titleTarget({
      elTitle: elItem.querySelector(isTrailer ? TRAILER_TITLE_SELECTOR : LEGACY_TITLE_SELECTOR),
      title
    }),
    {
      elAnimated: elViews,
      text: viewCountText
    },
    {
      elAnimated: elPublished,
      text: publishedTimeText
    }
  ];
  return isTrailer ? targets.filter(({ text }) => text !== "") : targets;
}

export function changingItemTextElements(change: Prettify<ItemTextChange>) {
  return changingElements(itemTextTargets(change));
}

export function applyItemTexts({ elItem, fresh }: Prettify<ItemTextChange>) {
  writeTexts(
    itemTextTargets({
      elItem,
      fresh
    })
  );
  setAttributeIfChanged({
    elNode: elItem.querySelector(SHORTS_TITLE_LINK_SELECTOR),
    name: "title",
    value: fresh.title
  });
}

export function collectLockupTextElements(elLockup: HTMLElement) {
  return {
    elTitle: elLockup.querySelector<HTMLElement>(LOCKUP_TITLE_SELECTOR),
    elHeading: elLockup.querySelector<HTMLElement>(LOCKUP_HEADING_SELECTOR),
    elTitleLink: elLockup.querySelector<HTMLAnchorElement>(LOCKUP_TITLE_LINK_SELECTOR),
    // One span per metadata part, in the order YouTube lists the parts.
    elMetadataParts: [...elLockup.querySelectorAll<HTMLElement>(LOCKUP_METADATA_PART_SELECTOR)]
  };
}

interface LockupTextChange {
  refs: ReturnType<typeof collectLockupTextElements>;
  fresh: VideoSnapshot;
}

// The painted spans mirror the parts one to one, so part N is written into span N without knowing
// what it says. A different count means YouTube changed the layout, which only a re-render can follow.
export function isLockupMetadataShapeMatching({ refs, fresh }: Prettify<LockupTextChange>) {
  return refs.elMetadataParts.length === fresh.metadataParts.length;
}

// A part's text sits in its innermost element; a channel byline nests it in a link that must survive.
function innermostElement(elNode: Element) {
  let elInnermost = elNode;
  while (elInnermost.childElementCount === 1 && elInnermost.firstElementChild) {
    elInnermost = elInnermost.firstElementChild;
  }
  return elInnermost;
}

function metadataPartTargets({ refs, fresh }: Prettify<LockupTextChange>) {
  const isPaired = isLockupMetadataShapeMatching({
    refs,
    fresh
  });
  return (isPaired ? fresh.metadataParts : []).flatMap(({ text, accessibilityLabel }, i) => {
    const elPart = refs.elMetadataParts[i];
    return elPart
      ? [
          {
            elAnimated: elPart,
            elText: innermostElement(elPart),
            text,
            accessibilityLabel
          }
        ]
      : [];
  });
}

function lockupTextTargets({ refs, fresh }: Prettify<LockupTextChange>) {
  return [
    titleTarget({
      elTitle: refs.elTitle,
      title: fresh.title
    }),
    ...metadataPartTargets({
      refs,
      fresh
    })
  ];
}

export function changingLockupTextElements(change: Prettify<LockupTextChange>) {
  return changingElements(lockupTextTargets(change));
}

export function applyLockupTextChanges({ refs, fresh }: Prettify<LockupTextChange>) {
  const { elTitle, elHeading, elTitleLink } = refs;
  const { title } = fresh;
  const paintedTitle = elTitle?.textContent ?? "";
  const paintedLabel = elTitleLink?.getAttribute("aria-label") ?? "";
  writeTexts(
    lockupTextTargets({
      refs,
      fresh
    })
  );
  setAttributeIfChanged({
    elNode: elHeading,
    name: "title",
    value: title
  });
  // The label is "{title} by {channel} {views} {time}"; only patch it when it starts with the old title.
  const isLabelPatchable = title !== "" && paintedTitle !== "" && paintedLabel.startsWith(paintedTitle);
  if (isLabelPatchable) {
    setAttributeIfChanged({
      elNode: elTitleLink,
      name: "aria-label",
      value: `${title}${paintedLabel.slice(paintedTitle.length)}`
    });
  }

  for (const { elAnimated, accessibilityLabel } of metadataPartTargets({
    refs,
    fresh
  })) {
    setAttributeIfChanged({
      elNode: elAnimated,
      name: "aria-label",
      value: accessibilityLabel
    });
  }
}
