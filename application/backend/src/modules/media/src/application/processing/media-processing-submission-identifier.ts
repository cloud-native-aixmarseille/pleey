import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { MediaProcessingSubmissionId } from '../../domain/processing/media-processing-submission.js';

@Injectable()
export class MediaProcessingSubmissionIdentifier extends UuidV7IdentifierParser<MediaProcessingSubmissionId> {
  constructor() {
    super('MediaProcessingSubmissionId');
  }
}
