import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import type { MediaStorageConfig } from '../infrastructure/media-config.token.js';

export class MediaConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  read() {
    return {
      mediaStorage: this.createMediaStorageConfig(),
      mediaProcessing: {
        timeoutMs: this.environment.getBoundedInteger('MEDIA_PROCESSING_TIMEOUT_MS', 1000, 300000),
        concurrency: this.environment.getBoundedInteger('MEDIA_PROCESSING_CONCURRENCY', 1, 8),
        memoryLimitMb: this.environment.getBoundedInteger('MEDIA_PROCESSING_MEMORY_LIMIT_MB', 256, 4096),
      },
    };
  }

  private createMediaStorageConfig(): MediaStorageConfig {
    const requireHttps = this.environment.getBoolean('MEDIA_REQUIRE_HTTPS');
    const bucket = this.environment.getRequiredString('MEDIA_STORAGE_BUCKET');
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes('..')) {
      throw new AppConfigurationError('MEDIA_STORAGE_BUCKET must be a valid S3 bucket name');
    }
    return {
      endpoint: this.readMediaUrl('MEDIA_STORAGE_ENDPOINT', requireHttps),
      region: this.environment.getRequiredString('MEDIA_STORAGE_REGION'),
      bucket,
      accessKeyId: this.environment.getRequiredString('MEDIA_STORAGE_ACCESS_KEY_ID'),
      secretAccessKey: this.environment.getRequiredString('MEDIA_STORAGE_SECRET_ACCESS_KEY'),
      forcePathStyle: this.environment.getBoolean('MEDIA_STORAGE_FORCE_PATH_STYLE'),
      publicBaseUrl: this.readMediaUrl('MEDIA_PUBLIC_BASE_URL', requireHttps),
      accessTtlSeconds: this.environment.getBoundedInteger('MEDIA_ACCESS_TTL_SECONDS', 60, 900),
    };
  }

  private readMediaUrl(name: string, requireHttps: boolean): string {
    const raw = this.environment.getRequiredString(name);
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new AppConfigurationError(`${name} must be a valid HTTP(S) URL`);
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      (requireHttps && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new AppConfigurationError(
        `${name} must be an HTTP(S) URL without credentials, query, or fragment and use HTTPS when MEDIA_REQUIRE_HTTPS is true`,
      );
    }
    return url.toString().replace(/\/+$/, '');
  }
}
