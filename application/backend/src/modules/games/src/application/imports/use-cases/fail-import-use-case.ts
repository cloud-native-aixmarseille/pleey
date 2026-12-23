import { Inject, Injectable } from '@nestjs/common';
import type { ImportSubmissionId } from '../../../domain/imports/entities/import-submission.js';
import { ImportSubmissionErrorCode } from '../../../domain/imports/enums/import-submission-error-code.enum.js';
import { ImportSubmissionStore } from '../ports/import-submission-store.js';

@Injectable()
export class FailImportUseCase {
  constructor(@Inject(ImportSubmissionStore) private readonly submissions: ImportSubmissionStore) {}
  execute(id: ImportSubmissionId): Promise<void> {
    return this.submissions.fail(id, ImportSubmissionErrorCode.PROCESSING_FAILED);
  }
}
