import { Injectable } from '@nestjs/common';
import { MediaErrorCode } from '@pleey/backend-media/domain';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { AbstractErrorCodeHttpStatusService } from '../../../shared/error-handling/abstract-error-code-http-status.service.js';

@Injectable()
export class MediaErrorHttpStatusService extends AbstractErrorCodeHttpStatusService<
  MediaErrorCode | MediaProcessingErrorCode
> {
  constructor() {
    super([...Object.values(MediaErrorCode), ...Object.values(MediaProcessingErrorCode)], {
      [MediaProcessingErrorCode.NOT_FOUND]: 404,
      [MediaProcessingErrorCode.CONFLICT]: 409,
      [MediaProcessingErrorCode.ACCESS_REVOKED]: 403,
      [MediaProcessingErrorCode.SUPERSEDED]: 409,
      [MediaProcessingErrorCode.INVALID_INPUT]: 400,
      [MediaProcessingErrorCode.PROCESSING_FAILED]: 503,
      [MediaErrorCode.MEDIA_NOT_FOUND]: 404,
      [MediaErrorCode.INVALID_MEDIA]: 400,
      [MediaErrorCode.MEDIA_UNAVAILABLE]: 503,
    });
  }
}
