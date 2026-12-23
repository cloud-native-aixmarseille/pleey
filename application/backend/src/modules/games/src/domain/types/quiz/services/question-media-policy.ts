import { Injectable } from '@nestjs/common';
import { type MediaEncodingProfile, MediaProcessingError } from '@pleey/backend-media/contracts';
import { SHARED_QUESTION_MEDIA_POLICY } from '@pleey/domain/game';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
@Injectable()
export class QuestionMediaPolicy {
  readonly profile: MediaEncodingProfile = {
    maximumInputBytes: SHARED_QUESTION_MEDIA_POLICY.maxFileSizeBytes,
    acceptedMimeTypes: SHARED_QUESTION_MEDIA_POLICY.acceptedMimeTypes,
    image: {
      maximumPixels: 25_000_000,
      maximumBytes: 512 * 1024,
      resize: { width: 1600, height: 900 },
      qualities: [80, 75, 70, 65],
    },
    video: {
      maximumPixels: 25_000_000,
      maximumBytes: SHARED_QUESTION_MEDIA_POLICY.maxFileSizeBytes,
      width: 1280,
      height: 720,
      frameRate: 30,
      audioBitRate: 128_000,
      maximumDurationSeconds: 60,
    },
    audio: { maximumBytes: 2 * 1024 * 1024, bitRate: 128_000, maximumDurationSeconds: 120 },
  };
  assertAccess(
    allowed: boolean,
    expectedProject: string,
    current: { readonly projectId: string; readonly deletionDates: readonly (Date | null)[] } | null,
  ): void {
    if (
      !allowed ||
      !current ||
      current.projectId !== expectedProject ||
      current.deletionDates.some((date) => date !== null)
    )
      throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
  }
  assertCurrent(current: string | null, submissionId: string): void {
    if (current !== submissionId) throw new MediaProcessingError(MediaProcessingErrorCode.SUPERSEDED);
  }
}
