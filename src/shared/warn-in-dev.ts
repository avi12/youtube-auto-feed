// The dev server defines __YTAF_DEBUG__ true; a store build leaves it false, so everything behind it strips out
declare const __YTAF_DEBUG__: boolean;

export const IS_DEV_BUILD = __YTAF_DEBUG__;

const given = new Set<string>();

/** Says once that YouTube's data no longer reads as expected. The feature behind it stands still, which nobody notices */
export function warnInDev(message: string) {
  const isWarningDue = IS_DEV_BUILD && !given.has(message);
  if (isWarningDue) {
    given.add(message);
    console.warn(`[ytaf] ${message}`);
  }
}
