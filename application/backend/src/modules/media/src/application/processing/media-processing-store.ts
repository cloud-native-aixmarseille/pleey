import type { UserId } from '@pleey/domain/identity';
import type { MediaEncodingProfile } from '../../domain/processing/media-encoding-profile.js';
import type {
  MediaProcessingInput,
  MediaProcessingOutput,
  MediaProcessingSubmission,
  MediaProcessingSubmissionId,
  MediaProcessingTarget,
  MediaSubmissionRequest,
} from '../../domain/processing/media-processing-submission.js';

export abstract class MediaProcessingStore {
  abstract assertAccess(
    target: MediaProcessingTarget,
    userId: UserId,
    expectedOrganization?: string,
  ): Promise<MediaEncodingProfile>;
  abstract accept(
    request: MediaSubmissionRequest,
    fileName: string,
    input: MediaProcessingInput,
  ): Promise<MediaProcessingSubmission>;
  abstract find(id: MediaProcessingSubmissionId): Promise<MediaProcessingSubmission | null>;
  abstract begin(id: MediaProcessingSubmissionId): Promise<MediaProcessingSubmission | null>;
  abstract publish(id: MediaProcessingSubmissionId, output: MediaProcessingOutput): Promise<MediaProcessingSubmission>;
  abstract fail(id: MediaProcessingSubmissionId, code: string): Promise<void>;
}
