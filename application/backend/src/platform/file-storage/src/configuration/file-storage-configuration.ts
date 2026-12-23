import { isAbsolute, resolve } from 'node:path';
import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { FileStorageProvider, type FileStorageSettings } from '../infrastructure/file-storage-settings.js';

export class FileStorageConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  read(): FileStorageSettings {
    const provider = this.environment.getRequiredString('FILE_STORAGE_PROVIDER');
    const timeoutMs = this.environment.has('FILE_STORAGE_TIMEOUT_MS')
      ? this.environment.getBoundedInteger('FILE_STORAGE_TIMEOUT_MS', 1000, 60000)
      : 30000;
    switch (provider) {
      case FileStorageProvider.FILESYSTEM: {
        const root = this.environment.getRequiredString('FILE_STORAGE_FILESYSTEM_ROOT');
        if (!isAbsolute(root) || resolve(root) === '/') {
          throw new AppConfigurationError('FILE_STORAGE_FILESYSTEM_ROOT must identify an absolute dedicated directory');
        }
        return { provider, timeoutMs, root: resolve(root) };
      }
      case FileStorageProvider.S3:
        return {
          provider,
          timeoutMs,
          endpoint: this.url('FILE_STORAGE_S3_ENDPOINT', false),
          publicEndpoint: this.url('FILE_STORAGE_S3_PUBLIC_ENDPOINT', true),
          region: this.environment.getRequiredString('FILE_STORAGE_S3_REGION'),
          bucket: this.name('FILE_STORAGE_S3_BUCKET', /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
          accessKeyId: this.environment.getRequiredString('FILE_STORAGE_S3_ACCESS_KEY_ID'),
          secretAccessKey: this.environment.getRequiredString('FILE_STORAGE_S3_SECRET_ACCESS_KEY'),
          virtualHostStyle: this.environment.getBooleanOrDefault('FILE_STORAGE_S3_VIRTUAL_HOST_STYLE', false),
        };
      default:
        throw new AppConfigurationError('FILE_STORAGE_PROVIDER must be filesystem or s3');
    }
  }

  private name(name: string, pattern: RegExp): string {
    const value = this.environment.getRequiredString(name);
    if (!pattern.test(value) || value.includes('..') || value.split('.').some((label) => label.length > 63)) {
      throw new AppConfigurationError(`${name} must be a valid bucket name`);
    }
    return value;
  }

  private url(name: string, browserVisible: boolean): string {
    const raw = this.environment.getRequiredString(name);
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new AppConfigurationError(`${name} must be an HTTP(S) URL`);
    }
    const requireHttps = browserVisible && this.environment.getBooleanOrDefault('FILE_STORAGE_REQUIRE_HTTPS', true);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      (requireHttps && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new AppConfigurationError(
        `${name} must be a trusted HTTP(S) endpoint without credentials, query or fragment`,
      );
    }
    return url.toString().replace(/\/+$/, '');
  }
}
