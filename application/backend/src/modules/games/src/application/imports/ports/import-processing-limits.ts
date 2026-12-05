export const IMPORT_PROCESSING_LIMITS = Symbol('IMPORT_PROCESSING_LIMITS');
export interface ImportProcessingLimits {
  readonly maximumBytes: number;
  readonly maximumItems: number;
}
