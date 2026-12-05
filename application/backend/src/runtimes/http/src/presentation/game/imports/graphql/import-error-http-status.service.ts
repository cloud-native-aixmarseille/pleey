import { Injectable } from '@nestjs/common';
import { ImportSubmissionErrorCode } from '@pleey/domain/processing';
import { AbstractErrorCodeHttpStatusService } from '../../../shared/error-handling/abstract-error-code-http-status.service.js';
@Injectable()
export class ImportErrorHttpStatusService extends AbstractErrorCodeHttpStatusService<ImportSubmissionErrorCode> {
  constructor() {
    super(Object.values(ImportSubmissionErrorCode), {
      [ImportSubmissionErrorCode.NOT_FOUND]: 404,
      [ImportSubmissionErrorCode.CONFLICT]: 409,
      [ImportSubmissionErrorCode.ACCESS_REVOKED]: 403,
      [ImportSubmissionErrorCode.INVALID_INPUT]: 400,
      [ImportSubmissionErrorCode.PROCESSING_FAILED]: 503,
    });
  }
}
