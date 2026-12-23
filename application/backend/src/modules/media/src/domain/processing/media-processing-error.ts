import { DomainError, type DomainErrorDefinition } from '@pleey/backend-primitives/errors';
import { MediaProcessingErrorCode } from '@pleey/domain/media';

export const MEDIA_PROCESSING_ERROR_DEFINITIONS = {
  [MediaProcessingErrorCode.NOT_FOUND]: {
    code: MediaProcessingErrorCode.NOT_FOUND,
    messageKey: 'media.processing.MEDIA_SUBMISSION_NOT_FOUND',
  },
  [MediaProcessingErrorCode.CONFLICT]: {
    code: MediaProcessingErrorCode.CONFLICT,
    messageKey: 'media.processing.MEDIA_SUBMISSION_CONFLICT',
  },
  [MediaProcessingErrorCode.ACCESS_REVOKED]: {
    code: MediaProcessingErrorCode.ACCESS_REVOKED,
    messageKey: 'media.processing.MEDIA_SUBMISSION_ACCESS_REVOKED',
  },
  [MediaProcessingErrorCode.SUPERSEDED]: {
    code: MediaProcessingErrorCode.SUPERSEDED,
    messageKey: 'media.processing.MEDIA_SUBMISSION_SUPERSEDED',
  },
  [MediaProcessingErrorCode.INVALID_INPUT]: {
    code: MediaProcessingErrorCode.INVALID_INPUT,
    messageKey: 'media.processing.MEDIA_SUBMISSION_INVALID_INPUT',
  },
  [MediaProcessingErrorCode.PROCESSING_FAILED]: {
    code: MediaProcessingErrorCode.PROCESSING_FAILED,
    messageKey: 'media.processing.MEDIA_SUBMISSION_PROCESSING_FAILED',
  },
} as const satisfies Record<MediaProcessingErrorCode, DomainErrorDefinition<MediaProcessingErrorCode>>;

export class MediaProcessingError extends DomainError<MediaProcessingErrorCode> {
  constructor(code: MediaProcessingErrorCode) {
    super(MEDIA_PROCESSING_ERROR_DEFINITIONS[code], { operation: 'media-processing' });
  }
}
