export enum ProcessingStatus {
  QUEUED = "queued",
  PROCESSING = "processing",
  SUCCEEDED = "succeeded",
  FAILED = "failed",
}

/** Only active submissions can resume native delivery. Terminal receipts remain final. */
export const ACTIVE_PROCESSING_STATUSES: readonly ProcessingStatus[] = [
  ProcessingStatus.QUEUED,
  ProcessingStatus.PROCESSING,
];

export interface ProcessingFailureLocation {
  readonly itemIndex?: number;
  readonly field?: string;
}

export enum ImportSubmissionErrorCode {
  NOT_FOUND = "IMPORT_SUBMISSION_NOT_FOUND",
  CONFLICT = "IMPORT_SUBMISSION_CONFLICT",
  ACCESS_REVOKED = "IMPORT_SUBMISSION_ACCESS_REVOKED",
  INVALID_INPUT = "IMPORT_SUBMISSION_INVALID_INPUT",
  PROCESSING_FAILED = "IMPORT_SUBMISSION_PROCESSING_FAILED",
}
