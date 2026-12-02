import { Injectable } from '@nestjs/common';
import { MediaErrorCode } from '@pleey/backend-media/domain';
import { AbstractErrorCodeHttpStatusService } from '../../../shared/error-handling/abstract-error-code-http-status.service.js';

@Injectable()
export class MediaErrorHttpStatusService extends AbstractErrorCodeHttpStatusService<MediaErrorCode> {
  constructor() {
    super(Object.values(MediaErrorCode), {
      [MediaErrorCode.INVALID_MEDIA]: 400,
      [MediaErrorCode.MEDIA_BUSY]: 503,
      [MediaErrorCode.MEDIA_UNAVAILABLE]: 503,
    });
  }
}
