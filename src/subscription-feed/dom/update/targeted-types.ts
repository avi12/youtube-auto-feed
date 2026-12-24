import type { VideoSnapshot } from "@/subscription-feed/types/video";

export interface TargetedUpdateParams {
  videoId: string;
  elItem: HTMLElement;
  previous: VideoSnapshot;
  fresh: VideoSnapshot;
}
