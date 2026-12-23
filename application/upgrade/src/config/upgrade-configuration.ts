import { AppEnvironment } from '@pleey/backend-configuration';

export class UpgradeConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  readProcessing() {
    return {
      concurrency: 1,
      timeoutMs: this.environment.has('MEDIA_PROCESSING_TIMEOUT_MS')
        ? this.environment.getBoundedInteger('MEDIA_PROCESSING_TIMEOUT_MS', 1000, 300000)
        : 120000,
      memoryLimitMb: this.environment.has('MEDIA_PROCESSING_MEMORY_LIMIT_MB')
        ? this.environment.getBoundedInteger('MEDIA_PROCESSING_MEMORY_LIMIT_MB', 256, 4096)
        : 1024,
    };
  }
}
