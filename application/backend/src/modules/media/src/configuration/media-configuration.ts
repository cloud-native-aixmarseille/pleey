import { AppEnvironment } from '@pleey/backend-configuration';

export class MediaConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  readAccessTtl(): number {
    return this.environment.has('MEDIA_ACCESS_TTL_SECONDS')
      ? this.environment.getBoundedInteger('MEDIA_ACCESS_TTL_SECONDS', 60, 900)
      : 300;
  }

  readProcessing() {
    return {
      timeoutMs: this.environment.getBoundedInteger('MEDIA_PROCESSING_TIMEOUT_MS', 1000, 300000),
      concurrency: this.environment.getBoundedInteger('MEDIA_PROCESSING_CONCURRENCY', 1, 8),
      memoryLimitMb: this.environment.getBoundedInteger('MEDIA_PROCESSING_MEMORY_LIMIT_MB', 256, 4096),
    };
  }
}
