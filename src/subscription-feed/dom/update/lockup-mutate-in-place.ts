import { contentImageWithBadgeState, contentImageWithPaintedBadge } from "@/subscription-feed/dom/new-badge/new-badge";
import type { LockupViewModel } from "@/subscription-feed/types/innertube";
import type { Prettify } from "@/subscription-feed/types/prettify";
import { videoIdFromLockup } from "@/subscription-feed/utils/video-id";

// Writing a fresh lockup over the one a tile holds, as a new object or in place. Both keep the
// already-loaded image bytes (so the <img> doesn't refetch the same picture), restore the channel avatar
// when the incoming payload omits it, and keep the "New" badge the incoming payload knows nothing about.

type ContentImage = LockupViewModel["contentImage"];

interface LockupPair {
  existing: LockupViewModel;
  incoming: LockupViewModel;
}

// The full URL (including the sqp/rs query) is the thumbnail identity key. The query, not the path,
// changes when a creator swaps the thumbnail; a path-only key would treat the new image as identical
// and keep grafting the stale bytes.
function thumbnailUrlKey(contentImage: ContentImage) {
  return contentImage?.thumbnailViewModel?.image?.sources?.[0]?.url;
}

type PreserveLoadedThumbnailParams = Prettify<{
  existing: ContentImage;
  incoming: ContentImage;
}>;

function preserveLoadedThumbnail({ existing, incoming }: PreserveLoadedThumbnailParams) {
  if (!incoming?.thumbnailViewModel) {
    return existing ?? incoming;
  }

  // Graft the loaded bytes only for the same picture. Keys differing means the existing image belongs
  // to a different video; reusing it would pair the new id with the old thumbnail (wrong-thumbnail bug).
  const loadedImage = existing?.thumbnailViewModel?.image;
  const isSamePicture = thumbnailUrlKey(existing) === thumbnailUrlKey(incoming);
  if (!loadedImage || !isSamePicture) {
    return incoming;
  }

  return {
    ...incoming,
    thumbnailViewModel: {
      ...incoming.thumbnailViewModel,
      image: loadedImage
    }
  };
}

type MetadataWithAvatarParams = Prettify<{
  metadata: LockupViewModel["metadata"];
  painted: LockupViewModel["metadata"];
}>;

function metadataWithAvatar({ metadata, painted }: MetadataWithAvatarParams) {
  const lockupMetadata = metadata?.lockupMetadataViewModel;
  const paintedAvatar = painted?.lockupMetadataViewModel?.image;
  const isAvatarRestoreNeeded = !!lockupMetadata && !lockupMetadata.image && !!paintedAvatar;
  if (!isAvatarRestoreNeeded) {
    return metadata;
  }

  return {
    ...metadata,
    lockupMetadataViewModel: {
      ...lockupMetadata,
      image: paintedAvatar
    }
  };
}

type MergeLockupViewModelParams = Prettify<
  LockupPair & {
    isContentImagePreserveForced: boolean;
  }
>;

export function mergeLockupViewModel({ existing, incoming, isContentImagePreserveForced }: MergeLockupViewModelParams) {
  const isThumbnailPreserved =
    isContentImagePreserveForced || thumbnailUrlKey(existing.contentImage) === thumbnailUrlKey(incoming.contentImage);
  return {
    ...incoming,
    contentImage: contentImageWithBadgeState({
      videoId: videoIdFromLockup(incoming),
      contentImage: isThumbnailPreserved
        ? preserveLoadedThumbnail({
            existing: existing.contentImage,
            incoming: incoming.contentImage
          })
        : incoming.contentImage
    }),
    metadata: metadataWithAvatar({
      metadata: incoming.metadata,
      painted: existing.metadata
    })
  };
}

type MutateLockupViewModelInPlaceParams = Prettify<
  LockupPair & {
    isContentImagePreserved: boolean;
  }
>;

export function mutateLockupViewModelInPlace({
  existing,
  incoming,
  isContentImagePreserved
}: MutateLockupViewModelInPlaceParams) {
  const painted = { ...existing };
  Object.assign(existing, incoming);
  existing.contentImage = contentImageWithPaintedBadge({
    painted: painted.contentImage,
    contentImage: isContentImagePreserved
      ? preserveLoadedThumbnail({
          existing: painted.contentImage,
          incoming: incoming.contentImage
        })
      : existing.contentImage
  });
  existing.metadata = metadataWithAvatar({
    metadata: existing.metadata,
    painted: painted.metadata
  });
}
