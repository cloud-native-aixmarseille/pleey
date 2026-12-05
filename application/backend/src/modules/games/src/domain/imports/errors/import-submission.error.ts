import { DomainError, type DomainErrorDefinition } from '@pleey/backend-primitives/errors';
import { ImportSubmissionErrorCode } from '../enums/import-submission-error-code.enum.js';

export const IMPORT_SUBMISSION_ERROR_DEFINITIONS: Record<
  ImportSubmissionErrorCode,
  DomainErrorDefinition<ImportSubmissionErrorCode>
> = {
  [ImportSubmissionErrorCode.NOT_FOUND]: {
    code: ImportSubmissionErrorCode.NOT_FOUND,
    messageKey: 'processing.errors.notFound',
  },
  [ImportSubmissionErrorCode.CONFLICT]: {
    code: ImportSubmissionErrorCode.CONFLICT,
    messageKey: 'processing.errors.conflict',
  },
  [ImportSubmissionErrorCode.ACCESS_REVOKED]: {
    code: ImportSubmissionErrorCode.ACCESS_REVOKED,
    messageKey: 'processing.errors.accessRevoked',
  },
  [ImportSubmissionErrorCode.INVALID_INPUT]: {
    code: ImportSubmissionErrorCode.INVALID_INPUT,
    messageKey: 'processing.errors.invalidInput',
  },
  [ImportSubmissionErrorCode.PROCESSING_FAILED]: {
    code: ImportSubmissionErrorCode.PROCESSING_FAILED,
    messageKey: 'processing.errors.failed',
  },
};

export class ImportSubmissionError extends DomainError<ImportSubmissionErrorCode> {
  constructor(code: ImportSubmissionErrorCode, context?: Record<string, unknown>) {
    super(IMPORT_SUBMISSION_ERROR_DEFINITIONS[code], context);
  }
}
