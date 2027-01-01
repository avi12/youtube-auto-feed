import { isInViewport, nextFrame } from "@/subscription-feed/dom/animations";
import { RICH_ITEM_SELECTOR } from "@/subscription-feed/dom/selectors";
import { isExtensionEnabled } from "@/subscription-feed/settings-state";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { type IronDropdownElement, isIronDropdown } from "@/subscription-feed/utils/polymer";
import { videoIdFromElement } from "@/subscription-feed/utils/video-id";

import { glideToRest, isInGlide, pinAtOffset, waitForGlide } from "./mirror-glide";

// A tile's "More actions" menu is a fixed-position dropdown lined up with the tile's menu button when it
// opens, and its actions act on that tile's video. A feed write rebinds tiles in place, so once the video
// moves, the button the menu was lined up with shows another video (or is gone) and the menu would hang
// over the wrong tile. The menu's video is read when it opens; every write lines the menu up with that
// video's button again, or closes it when the video left the feed or the screen.
//
// YouTube refits the menu itself when the window resizes, against the button it was lined up with. Any
// re-render of the tile (a metadata update) replaces that button, so a resize would throw the menu to the
// corner; the menu is lined up with its video's live button on every resize too. A resize mid-glide moves
// the slot its tile is gliding to, so the menu drops its own glide and is refit to its moving button on
// every frame until the tile has settled.

type OpenMenu = Prettify<{
  /** Stays the same while this menu is open, however often it is lined up again */
  opening: symbol;
  elDropdown: IronDropdownElement;
  elAnchor: Element;
  elItem: HTMLElement;
  videoId: string;
  buttonLabel: string;
}>;

let openMenu: OpenMenu | null = null;
let followedOpening: symbol | null = null;

function recordOpenedMenu(event: Event) {
  const [elDropdown] = event.composedPath();
  if (!isIronDropdown(elDropdown)) {
    return;
  }

  const elAnchor = elDropdown.positionTarget;
  if (!elAnchor) {
    return;
  }

  const elButton = elAnchor.matches("button") ? elAnchor : elAnchor.querySelector("button");
  const elItem = elButton?.closest<HTMLElement>(RICH_ITEM_SELECTOR);
  const videoId = elItem && videoIdFromElement(elItem);
  const buttonLabel = elButton?.getAttribute("aria-label");
  if (!elItem || !videoId || !buttonLabel) {
    return;
  }

  openMenu = {
    opening: Symbol(videoId),
    elDropdown,
    elAnchor,
    elItem,
    videoId,
    buttonLabel
  };
}

// The dropdown is shared by every popup, so it is still this menu only while it is aligned where it was left.
// Switched off, the extension leaves the feed and its menus alone.
function trackedOpenMenu() {
  const isTracked =
    isExtensionEnabled() && !!openMenu?.elDropdown.opened && openMenu.elDropdown.positionTarget === openMenu.elAnchor;
  return isTracked ? openMenu : null;
}

// Asked after every wait: by then the viewer may have closed the menu and opened another in the same dropdown.
function isStillOpen(opening: symbol) {
  return trackedOpenMenu()?.opening === opening;
}

function distanceBetweenCenters({ left, right }: { left: DOMRect; right: DOMRect }) {
  return Math.hypot(
    left.left + left.width / 2 - (right.left + right.width / 2),
    left.top + left.height / 2 - (right.top + right.height / 2)
  );
}

type MenuTarget = Prettify<{
  elButton: HTMLElement;
  elItem: HTMLElement;
}>;

// The tile the menu was last lined up with, while it still shows the menu's video. A feed write rebinds tiles
// to other videos, and a video can sit in more than one band, so otherwise the copy beside the menu is taken.
function findMenuTarget({ elDropdown, elItem, videoId, buttonLabel }: OpenMenu) {
  const menuRect = elDropdown.getBoundingClientRect();
  const buttonSelector = `button[aria-label="${CSS.escape(buttonLabel)}"]`;
  const isItemShowingVideo = elItem.isConnected && videoIdFromElement(elItem) === videoId;
  const elCandidates = isItemShowingVideo
    ? [elItem]
    : [...document.querySelectorAll<HTMLElement>(RICH_ITEM_SELECTOR)].filter(
        elCandidate => videoIdFromElement(elCandidate) === videoId
      );
  function distanceFromMenu({ elButton }: MenuTarget) {
    return distanceBetweenCenters({
      left: elButton.getBoundingClientRect(),
      right: menuRect
    });
  }

  const [nearest] = elCandidates
    .flatMap(elCandidate =>
      [...elCandidate.querySelectorAll<HTMLElement>(buttonSelector)].map(elButton => ({
        elButton,
        elItem: elCandidate
      }))
    )
    .sort((left, right) => distanceFromMenu(left) - distanceFromMenu(right));
  return nearest ?? null;
}

type LineUpMenuParams = Prettify<{
  menu: OpenMenu;
  target: MenuTarget;
}>;

function lineUpMenu({ menu, target }: LineUpMenuParams) {
  const { elDropdown } = menu;
  const { elButton, elItem } = target;
  // The refit offsets the menu's own glide, so a glide left in flight would carry it off the button.
  elDropdown.style.transition = "";
  elDropdown.style.translate = "";
  elDropdown.positionTarget = elButton;
  elDropdown.refit();
  openMenu = {
    ...menu,
    elAnchor: elButton,
    elItem
  };
}

// Lines the menu up with its video, or closes it when the video is gone or off screen. Returns how far the
// menu jumped to get there, and whether its tile is about to glide there.
export function alignOpenMenuToItsVideo() {
  const menu = trackedOpenMenu();
  if (!menu) {
    return null;
  }

  const { elDropdown } = menu;
  const menuRect = elDropdown.getBoundingClientRect();
  const target = findMenuTarget(menu);
  if (!target) {
    elDropdown.close();
    return null;
  }

  // A tile pinned for its glide still stands at its old slot; the menu goes where the tile comes to rest.
  const { style } = target.elItem;
  const pinnedTranslate = style.translate;
  style.translate = "";
  const isOnScreen = isInViewport(target.elButton);
  if (isOnScreen) {
    lineUpMenu({
      menu,
      target
    });
  }

  style.translate = pinnedTranslate;

  if (!isOnScreen) {
    elDropdown.close();
    return null;
  }

  const realignedRect = elDropdown.getBoundingClientRect();
  return {
    opening: menu.opening,
    elDropdown,
    isTilePinned: pinnedTranslate !== "",
    deltaX: menuRect.left - realignedRect.left,
    deltaY: menuRect.top - realignedRect.top
  };
}

// Lines the menu up with its video's button where it stands now, unless a glide is carrying it there.
function reanchorOpenMenu() {
  const menu = trackedOpenMenu();
  if (!menu || isInGlide(menu.elDropdown)) {
    return;
  }

  const target = findMenuTarget(menu);
  if (!target) {
    return;
  }

  lineUpMenu({
    menu,
    target
  });
}

async function followMenuThroughResize({ opening, elDropdown, elItem }: OpenMenu) {
  followedOpening = opening;
  elDropdown.style.transition = "";
  elDropdown.style.translate = "";
  try {
    while (isInGlide(elItem) && isStillOpen(opening)) {
      elDropdown.refit();
      await nextFrame();
    }
  } finally {
    if (followedOpening === opening) {
      followedOpening = null;
    }
  }

  if (isStillOpen(opening)) {
    reanchorOpenMenu();
  }
}

function handleResize() {
  const menu = trackedOpenMenu();
  if (!menu || followedOpening === menu.opening) {
    return;
  }

  if (isInGlide(menu.elDropdown)) {
    followMenuThroughResize(menu).catch(() => {});
    return;
  }

  reanchorOpenMenu();
}

export function startOpenMenuTracking(signal: AbortSignal) {
  document.addEventListener("iron-overlay-opened", recordOpenedMenu, {
    capture: true,
    signal
  });
  // YouTube changes the number of columns a moment after the window resized, which resizes the tile once more
  const tileObserver = new ResizeObserver(handleResize);
  addEventListener(
    "resize",
    () => {
      handleResize();
      tileObserver.disconnect();

      if (openMenu) {
        tileObserver.observe(openMenu.elItem);
      }
    },
    { signal }
  );
  signal.addEventListener("abort", () => tileObserver.disconnect(), { once: true });
}

export type MenuPin = Prettify<{
  opening: symbol;
  elDropdown: IronDropdownElement;
  translate: string;
}>;

// Stands the menu back where it was, so it glides along with its tile on release; a tile that jumps (one
// outside the glide zone, or a shelf pushed down) takes its menu with it at once. Returns the pin to release.
export function pinOpenMenuToItsVideo() {
  const followed = alignOpenMenuToItsVideo();
  if (!followed?.isTilePinned) {
    return null;
  }

  const { opening, elDropdown, deltaX, deltaY } = followed;
  const isPinned = pinAtOffset({
    elGlider: elDropdown,
    deltaX,
    deltaY
  });
  return isPinned
    ? {
        opening,
        elDropdown,
        translate: elDropdown.style.translate
      }
    : null;
}

// A resize during the glide refits the menu against its moving tile, so it is lined up once more at rest.
// Only the pin's own offset is ever touched: another write may have pinned the menu anew since, or another
// extension taken the dropdown over. A menu closed or taken meanwhile just gets that offset wiped.
export async function releaseOpenMenu(menuPin: MenuPin | null) {
  if (!menuPin || menuPin.elDropdown.style.translate !== menuPin.translate) {
    return;
  }

  const { opening, elDropdown } = menuPin;
  if (!isStillOpen(opening)) {
    elDropdown.style.transition = "";
    elDropdown.style.translate = "";
    return;
  }

  glideToRest(elDropdown);

  const isReanchorDue = (await waitForGlide(elDropdown)) && isStillOpen(opening);
  if (isReanchorDue) {
    reanchorOpenMenu();
  }
}
