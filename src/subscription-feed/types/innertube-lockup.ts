import type { z } from "@/shared/zod";
import type { thumbnailSchema } from "@/subscription-feed/youtube-api/schemas-renderers";

// Newer renderer format for regular videos, plus the shortsLockupViewModel inside the Shorts shelf.

export enum LockupContentType {
  Shorts = "LOCKUP_CONTENT_TYPE_SHORTS"
}

export enum LockupBadgeStyle {
  Live = "THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE",
  Upcoming = "THUMBNAIL_OVERLAY_BADGE_STYLE_UPCOMING",
  Special = "THUMBNAIL_OVERLAY_BADGE_STYLE_SPECIAL"
}

export enum LockupBadgePosition {
  TopStart = "THUMBNAIL_OVERLAY_BADGE_POSITION_TOP_START"
}

export type ImageSource = z.infer<typeof thumbnailSchema>;

interface ImageSources {
  sources?: ImageSource[];
}

interface LockupThumbnailBadge {
  thumbnailBadgeViewModel?: {
    badgeStyle?: LockupBadgeStyle;
    text?: string;
    rendererContext?: {
      accessibilityContext?: { label?: string };
    };
  };
}

// The duration and progress bar ride the bottom overlay; a corner marker like "New" is its own overlay
// with a position of its own.
export interface LockupThumbnailOverlay {
  thumbnailBottomOverlayViewModel?: {
    badges?: LockupThumbnailBadge[];
    progressBar?: {
      thumbnailOverlayProgressBarViewModel?: { startPercent?: number };
    };
  };
  thumbnailOverlayBadgeViewModel?: {
    thumbnailBadges?: LockupThumbnailBadge[];
    position?: LockupBadgePosition;
  };
}

interface LockupMetadataPart {
  text?: { content?: string };
  accessibilityLabel?: string;
}

export interface LockupViewModel {
  contentId: string;
  videoId?: string;
  contentType: LockupContentType;
  contentImage?: {
    thumbnailViewModel?: {
      image?: ImageSources;
      overlays?: LockupThumbnailOverlay[];
    };
  };
  metadata?: {
    lockupMetadataViewModel?: {
      title?: { content?: string };
      metadata?: {
        contentMetadataViewModel?: { metadataRows?: { metadataParts?: LockupMetadataPart[] }[] };
      };
      image?: {
        decoratedAvatarViewModel?: {
          avatar?: {
            avatarViewModel?: { image?: ImageSources };
          };
          liveData?: { liveBadgeText?: string };
        };
        // Collaborative videos use a stacked avatar; `avatars` has one entry per channel.
        avatarStackViewModel?: {
          avatars?: unknown[];
        };
      };
    };
  };
}

export interface ShortsLockupViewModel {
  accessibilityText?: string;
  onTap?: {
    innertubeCommand?: {
      reelWatchEndpoint?: { videoId: string };
    };
  };
  overlayMetadata?: {
    primaryText?: { content?: string };
    secondaryText?: { content?: string };
  };
  thumbnail?: ImageSources;
  thumbnailViewModel?: {
    thumbnailViewModel?: { image?: ImageSources };
  };
}
