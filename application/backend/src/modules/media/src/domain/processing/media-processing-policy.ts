import { Injectable } from '@nestjs/common';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { ACTIVE_PROCESSING_STATUSES, type ProcessingStatus } from '@pleey/domain/processing';
import type { MediaEncodingProfile } from './media-encoding-profile.js';
import { MediaProcessingError } from './media-processing-error.js';

@Injectable()
export class MediaProcessingPolicy {
  isTerminal(status: ProcessingStatus): boolean {
    return !ACTIVE_PROCESSING_STATUSES.includes(status);
  }
  assertMetadata(profile: MediaEncodingProfile, fileName: string, mimeType: string): void {
    if (fileName.length < 1 || fileName.length > 255 || !profile.acceptedMimeTypes.includes(mimeType))
      throw new MediaProcessingError(MediaProcessingErrorCode.INVALID_INPUT);
  }
  assertSameRequest(actual: string, expected: string): void {
    if (actual !== expected) throw new MediaProcessingError(MediaProcessingErrorCode.CONFLICT);
  }
  assertOrganization(actual: string, expected: string): void {
    if (actual !== expected) throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
  }
}
