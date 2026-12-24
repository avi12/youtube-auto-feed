import { z } from "@/shared/zod";
import { createGuard, METHOD_SCHEMA } from "@/shared/zod-guard";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { isPolymerElement } from "./polymer";

// YouTube is moving its elements off Polymer onto signal components, one element at a time. Such an
// element's `data` reads back as a placeholder symbol: the value sits behind the accessor YouTube bound to
// it, and assigning `data` goes through YouTube's own setter, which repaints the element. Every read and
// write of an element's data goes through here, so either kind works wherever the rollout stands.

const isPropsHost = createGuard(z.looseObject({ data: z.unknown() }));
const isAccessor = createGuard(METHOD_SCHEMA);

export function elementData(element: Element) {
  const data = "data" in element ? element.data : undefined;
  if (typeof data !== "symbol") {
    return data;
  }

  const props = "rawProps" in element ? element.rawProps : undefined;
  if (!isPropsHost(props)) {
    return undefined;
  }

  const { data: boundData } = props;
  return isAccessor(boundData) ? boundData() : boundData;
}

type WriteElementDataParams = Prettify<{
  element: Element;
  data: object;
}>;

export function writeElementData({ element, data }: WriteElementDataParams) {
  if (isPolymerElement(element)) {
    element.set("data", data);
    return;
  }

  Object.assign(element, { data });
}
