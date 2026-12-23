import { Inject, Injectable } from '@nestjs/common';
import { isDomainError } from '@pleey/backend-primitives/errors';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { MediaErrorCode } from '../../../domain/enums/media-error-code.enum.js';
import { MediaOutputPolicy } from '../../../domain/processing/media-output-policy.js';
import { MediaProcessingError } from '../../../domain/processing/media-processing-error.js';
import type { MediaProcessingSubmissionId } from '../../../domain/processing/media-processing-submission.js';
import { MediaProcessingFiles } from '../media-processing-files.js';
import { MediaProcessingStore } from '../media-processing-store.js';
import { MediaSubmissionProcessor } from '../media-submission-processor.js';

@Injectable()
export class ProcessMediaUseCase {
  constructor(
    @Inject(MediaProcessingStore) private readonly submissions: MediaProcessingStore,
    @Inject(MediaProcessingFiles) private readonly files: MediaProcessingFiles,
    @Inject(MediaSubmissionProcessor) private readonly processor: MediaSubmissionProcessor,
    private readonly policy: MediaOutputPolicy,
  ) {}
  async execute(id: MediaProcessingSubmissionId, signal: AbortSignal): Promise<void> {
    try {
      signal.throwIfAborted();
      const submission = await this.submissions.begin(id);
      if (!submission) return;
      const input = await this.files.read(submission.input, submission.profile.maximumInputBytes, signal);
      const processed = await this.processor.process(submission.profile, input, signal);
      signal.throwIfAborted();
      const output = await this.files.prepareOutput(
        processed,
        signal,
        this.policy.maximumOutputBytes(submission.profile),
      );
      try {
        signal.throwIfAborted();
        await this.submissions.publish(id, output);
      } catch (error) {
        // Failed publication cannot delete a retained output after an uncertain successful commit.
        await this.files.discard(output.reference);
        throw error;
      }
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof MediaProcessingError) {
        await this.submissions.fail(id, error.code);
      } else if (isDomainError(error) && error.code === MediaErrorCode.INVALID_MEDIA) {
        await this.submissions.fail(id, MediaProcessingErrorCode.INVALID_INPUT);
      } else {
        throw error;
      }
    }
  }
}
