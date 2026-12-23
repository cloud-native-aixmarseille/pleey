import { Injectable } from '@nestjs/common';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { MEDIA_ERROR_DEFINITIONS, MediaErrorCode } from '../enums/media-error-code.enum.js';
import type { MediaEncodingProfile } from './media-encoding-profile.js';
import { MediaProcessingError } from './media-processing-error.js';
import type { MediaProcessingOutput } from './media-processing-submission.js';

@Injectable()
export class MediaOutputPolicy {
  static readonly encodingPaddingSeconds = 0.15;

  maximumOutputBytes(profile: MediaEncodingProfile): number {
    return Math.max(profile.image.maximumBytes, profile.video?.maximumBytes ?? 0, profile.audio?.maximumBytes ?? 0);
  }
  assertSource(profile: MediaEncodingProfile, mimeType: string, size: number): void {
    if (size < 1 || size > profile.maximumInputBytes) this.invalid('upload-byte-limit');
    if (!profile.acceptedMimeTypes.includes(mimeType)) this.invalid('unsupported-content-type');
  }
  assertDuration(duration: number, maximum: number, output: boolean): void {
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > maximum + (output ? MediaOutputPolicy.encodingPaddingSeconds : 0)
    )
      this.invalid('duration-limit');
  }
  assertPreservedDuration(original: number, encoded: number): void {
    if (Math.abs(encoded - original) > MediaOutputPolicy.encodingPaddingSeconds) this.invalid('duration-changed');
  }
  assert(profile: MediaEncodingProfile, output: MediaProcessingOutput): void {
    const budget =
      output.contentType === 'image/webp'
        ? profile.image.maximumBytes
        : output.contentType === 'video/mp4'
          ? profile.video?.maximumBytes
          : output.contentType === 'audio/mpeg'
            ? profile.audio?.maximumBytes
            : undefined;
    if (
      !budget ||
      output.size < 1 ||
      output.size > this.maximumOutputBytes(profile) ||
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
  private invalid(reason: string): never {
    throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.INVALID_MEDIA], { reason });
  }
}
