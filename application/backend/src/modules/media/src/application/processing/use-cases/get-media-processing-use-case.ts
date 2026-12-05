import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { MediaProcessingError } from '../../../domain/processing/media-processing-error.js';
import type { MediaProcessingSubmissionId } from '../../../domain/processing/media-processing-submission.js';
import { MediaProcessingStore } from '../media-processing-store.js';

@Injectable()
export class GetMediaProcessingUseCase {
  constructor(@Inject(MediaProcessingStore) private readonly submissions: MediaProcessingStore) {}
  async execute(id: MediaProcessingSubmissionId, userId: UserId) {
    const submission = await this.submissions.find(id);
    if (!submission || submission.userId !== userId) throw new MediaProcessingError(MediaProcessingErrorCode.NOT_FOUND);
    await this.submissions.assertAccess(submission.target, userId, submission.organizationId);
    return submission;
  }
}
