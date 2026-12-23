export type MediaProcessingConfig = {
  readonly timeoutMs: number;
  readonly concurrency: number;
  readonly memoryLimitMb: number;
};

export const MEDIA_PROCESSING_CONFIG = Symbol('MEDIA_PROCESSING_CONFIG');
export const MEDIA_ACCESS_TTL_SECONDS = Symbol('MediaAccessTtlSeconds');
