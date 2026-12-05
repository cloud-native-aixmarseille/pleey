import { SHARED_QUESTION_MEDIA_POLICY } from '@pleey/domain/game';
import { MediaProcessingPurpose } from '@pleey/domain/media';
import { THEME_ASSET_POLICY } from '@pleey/domain/theme';
export class MediaUploadPolicy {
  accepts(purpose: MediaProcessingPurpose, file: { readonly type: string; readonly size: number }): boolean {
    const policy = purpose === MediaProcessingPurpose.QUESTION ? SHARED_QUESTION_MEDIA_POLICY : THEME_ASSET_POLICY;
    return (
      file.size > 0 &&
      file.size <= policy.maxFileSizeBytes &&
      policy.acceptedMimeTypes.some((type) => type === file.type)
    );
  }
}
