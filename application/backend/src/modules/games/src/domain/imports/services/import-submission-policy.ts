import { Injectable } from '@nestjs/common';
import { ACTIVE_PROCESSING_STATUSES, type ProcessingStatus } from '@pleey/domain/processing';
import { ImportSubmissionErrorCode } from '../enums/import-submission-error-code.enum.js';
import { ImportSubmissionError } from '../errors/import-submission.error.js';

@Injectable()
export class ImportSubmissionPolicy {
  isTerminal(status: ProcessingStatus): boolean {
    return !ACTIVE_PROCESSING_STATUSES.includes(status);
  }
  assertAccess(allowed: boolean): void {
    if (!allowed) {
      throw new ImportSubmissionError(ImportSubmissionErrorCode.ACCESS_REVOKED);
    }
  }
  assertSameRequest(actual: string, expected: string): void {
    if (actual !== expected) throw new ImportSubmissionError(ImportSubmissionErrorCode.CONFLICT);
  }
  assertItemCount(count: number, maximum: number): void {
    if (count < 1 || count > maximum) throw new ImportSubmissionError(ImportSubmissionErrorCode.INVALID_INPUT);
  }
}
