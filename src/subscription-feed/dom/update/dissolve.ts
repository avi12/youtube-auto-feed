import { isAnimationsEnabled } from "@/subscription-feed/settings-state";
import type { Prettify } from "@/subscription-feed/types/prettify";

// Per-element pulse instead of a document-level view transition: a page-wide transition leaves every
// tile un-hittable for its duration (pointer hit-testing falls through to <html>), and these edits fire
// constantly as tiles scroll in, so serialized transitions would chain into seconds of dead grid.

const UPDATED_CLASS = "ytaf-updated";

type ApplyWithDissolveParams = Prettify<{
  elements: HTMLElement[];
  apply: () => void;
}>;

export function applyWithDissolve({ elements, apply }: ApplyWithDissolveParams) {
  apply();

  if (!isAnimationsEnabled()) {
    return;
  }

  for (const elTarget of elements) {
    elTarget.classList.remove("ytaf-new", UPDATED_CLASS);
    requestAnimationFrame(() => {
      elTarget.classList.add(UPDATED_CLASS);
      elTarget.addEventListener("animationend", () => elTarget.classList.remove(UPDATED_CLASS), { once: true });
    });
  }
}

type SetAttributeIfChangedParams = Prettify<{
  elNode: Element | null;
  name: string;
  value: string;
}>;

export function setAttributeIfChanged({ elNode, name, value }: SetAttributeIfChangedParams) {
  const isUpdateNeeded = elNode !== null && value !== "" && elNode.getAttribute(name) !== value;
  if (!isUpdateNeeded) {
    return;
  }

  elNode.setAttribute(name, value);
}
