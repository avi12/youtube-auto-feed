import { isHtmlElement } from "@/shared/dom-guards";
import { LOCKUP_SELECTOR, SHORTS_LOCKUP_SELECTOR } from "@/subscription-feed/dom/selectors";

import { SURVIVOR_GLIDE_CURVE } from "./mirror-constants";
import { paintBackground } from "./mirror-images";
import { thumbnailContainerInItem, thumbnailImgsInItem } from "./mirror-tiles";

// A leaving tile's node is reused by Polymer the instant the shorter contents are written, so instead
// of animating it out we clone a fixed-position snapshot ("ghost") that survives the write and dissolves
// in place. Cloning the view-model keeps thumbnail and metadata together; a legacy renderer that can't
// be cloned falls back to a thumbnail-only ghost.
const GHOST_CLONEABLE_SELECTOR = `${LOCKUP_SELECTOR}, ${SHORTS_LOCKUP_SELECTOR}`;
const REMOVAL_GHOST_ATTR = "data-ytaf-removal-ghost";

export function createRemovalGhosts(elRemovedTiles: HTMLElement[]) {
  const ghosts = elRemovedTiles.flatMap(elTile => createGhost(elTile) ?? []);
  document.body.append(...ghosts);
  return ghosts;
}

function createGhost(elTile: HTMLElement) {
  // A grid tile wraps its view-model; a related-list tile is the view-model itself.
  const elCloneable = elTile.matches(GHOST_CLONEABLE_SELECTOR)
    ? elTile
    : elTile.querySelector<HTMLElement>(GHOST_CLONEABLE_SELECTOR);
  const elSource = [elCloneable, thumbnailContainerInItem(elTile)].find(
    elCandidate => !!elCandidate?.getBoundingClientRect().width
  );
  const isClone = elSource === elCloneable;
  const url = thumbnailImgsInItem(elTile)
    .map(elImg => elImg.currentSrc || elImg.src)
    .find(Boolean);
  if (!elSource || (!isClone && !url)) {
    return null;
  }

  const elGhost = isClone ? elSource.cloneNode(true) : document.createElement("div");
  if (!isHtmlElement(elGhost)) {
    return null;
  }

  const rect = elSource.getBoundingClientRect();
  elGhost.setAttribute(REMOVAL_GHOST_ATTR, "1");
  const { style } = elGhost;
  style.position = "fixed";
  style.left = `${rect.left}px`;
  style.top = `${rect.top}px`;
  style.width = `${rect.width}px`;
  style.height = `${rect.height}px`;
  style.margin = "0";
  style.zIndex = "2000";
  style.pointerEvents = "none";

  if (!isClone) {
    style.borderRadius = getComputedStyle(elSource).borderRadius;
  }

  // The cloned <img> re-decodes from cache, so hold its already-painted picture as a background.
  const elPainted = isClone ? elGhost.querySelectorAll<HTMLElement>("yt-thumbnail-view-model img") : [elGhost];
  for (const elTarget of url ? elPainted : []) {
    paintBackground({
      elTarget,
      url: url ?? ""
    });
  }
  return elGhost;
}

export function dissolveRemovalGhosts(ghosts: HTMLElement[]) {
  // Dissolve over the survivor glide with the same easing, so the ghost keeps covering the vacated
  // slot until the neighbour slides into it - a shorter/faster fade leaves a one-frame empty flash.
  for (const elGhost of ghosts) {
    elGhost.style.transition = `opacity ${SURVIVOR_GLIDE_CURVE}, scale ${SURVIVOR_GLIDE_CURVE}`;
    elGhost.style.opacity = "0";
    elGhost.style.scale = "0.85";
    elGhost.addEventListener("transitionend", () => elGhost.remove(), { once: true });
  }
}

// Each writer clears its own ghosts: a shelf and the grid may be reflowing at the same time.
export function clearRemovalGhosts(ghosts: HTMLElement[]) {
  for (const elGhost of ghosts) {
    elGhost.remove();
  }
}
