import { Inject, Injectable } from '@nestjs/common';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import type { MediaProcessingSubmissionId } from '../../../domain/processing/media-processing-submission.js';
import { MediaProcessingStore } from '../media-processing-store.js';

@Injectable()
export class FailMediaProcessingUseCase {
  constructor(@Inject(MediaProcessingStore) private readonly submissions: MediaProcessingStore) {}
  execute(id: MediaProcessingSubmissionId): Promise<void> {
    return this.submissions.fail(id, MediaProcessingErrorCode.PROCESSING_FAILED);
  }
}
