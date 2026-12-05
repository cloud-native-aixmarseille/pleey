import { Injectable } from '@nestjs/common';
import { SHARED_QUESTION_MEDIA_POLICY } from '@pleey/domain/game';
import { MediaProcessingErrorCode, MediaProcessingPurpose } from '@pleey/domain/media';
import { THEME_ASSET_POLICY } from '@pleey/domain/theme';
import { MediaProcessingError } from './media-processing-error.js';
import type { MediaProcessingOutput } from './media-processing-submission.js';

@Injectable()
export class MediaOutputPolicy {
  assert(purpose: MediaProcessingPurpose, output: MediaProcessingOutput): void {
    const supported =
      purpose === MediaProcessingPurpose.THEME_ASSET ? ['image/webp'] : ['image/webp', 'video/mp4', 'audio/mpeg'];
    if (
      output.size < 1 ||
      output.size >
        (purpose === MediaProcessingPurpose.QUESTION
          ? SHARED_QUESTION_MEDIA_POLICY.maxFileSizeBytes
          : THEME_ASSET_POLICY.maxFileSizeBytes) ||
      !supported.includes(output.contentType) ||
      (output.contentType !== 'audio/mpeg' &&
        (output.width === null ||
          output.height === null ||
          !Number.isInteger(output.width) ||
          !Number.isInteger(output.height) ||
          output.width < 1 ||
          output.height < 1))
    ) {
      throw new MediaProcessingError(MediaProcessingErrorCode.INVALID_INPUT);
    }
  }
}
