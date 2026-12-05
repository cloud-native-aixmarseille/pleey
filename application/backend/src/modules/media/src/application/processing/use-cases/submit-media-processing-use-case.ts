import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { Capability } from '@pleey/domain/capabilities';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { MediaProcessingError } from '../../../domain/processing/media-processing-error.js';
import { MediaProcessingPolicy } from '../../../domain/processing/media-processing-policy.js';
import type { MediaSubmissionRequest } from '../../../domain/processing/media-processing-submission.js';
import { MediaProcessingFiles, type MediaProcessingUploadSource } from '../media-processing-files.js';
import { MediaProcessingStore } from '../media-processing-store.js';

@Injectable()
export class SubmitMediaProcessingUseCase {
  constructor(
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
    private readonly policy: MediaProcessingPolicy,
    @Inject(MediaProcessingStore) private readonly submissions: MediaProcessingStore,
    @Inject(MediaProcessingFiles) private readonly files: MediaProcessingFiles,
  ) {}
  async execute(request: MediaSubmissionRequest, source: MediaProcessingUploadSource) {
    this.capabilities.require(Capability.MEDIA);
    await this.submissions.assertAccess(request.target, request.userId);
    const limit = this.policy.maximumBytes(request.target.purpose);
    const upload = await source.open(limit);
    this.policy.assertMetadata(request.target.purpose, upload.fileName, upload.mimeType);
    const input = await this.files.stage(upload.readChunks(), upload.mimeType, limit);
    if (input.size === 0) throw new MediaProcessingError(MediaProcessingErrorCode.INVALID_INPUT);
    return this.submissions.accept(request, upload.fileName, input);
  }
}
