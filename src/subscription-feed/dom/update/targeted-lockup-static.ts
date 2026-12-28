import type { VideoSnapshot } from "@/subscription-feed/types/video";

import { mutateLockupMetadata } from "./lockup-model";
import { rebuildPolymerRenderer } from "./polymer-rebuild";
import { repaintTileLockup } from "./watch-progress";

interface StaticLockupChangesParams {
  videoId: string;
  elItem: HTMLElement;
  freshRawRenderer: VideoSnapshot["rawRenderer"];
  freshLockup: Parameters<typeof mutateLockupMetadata>[0]["incoming"] | null;
  isWatchProgressChanged: boolean;
}

export function applyStaticLockupChanges({
  videoId,
  elItem,
  freshRawRenderer,
  freshLockup,
  isWatchProgressChanged
}: StaticLockupChangesParams) {
  if (freshLockup) {
    mutateLockupMetadata({
      videoId,
      elItem,
      incoming: freshLockup,
      preserveContentImage: true
    });
  }

  if (!isWatchProgressChanged) {
    return;
  }

  if (!repaintTileLockup(elItem)) {
    rebuildPolymerRenderer({
      videoId,
      elItem,
      rawRenderer: freshRawRenderer,
      isContentImagePreserveForced: true
    });
  }
}
