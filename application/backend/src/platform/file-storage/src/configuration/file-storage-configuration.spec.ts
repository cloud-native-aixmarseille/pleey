import { AppEnvironment } from '@pleey/backend-configuration';
import { createAppEnvironmentFixture } from '@pleey/backend-configuration/testing';
import { describe, expect, it } from 'vitest';
import { FileStorageProvider } from '../infrastructure/file-storage-settings.js';
import { FileStorageConfiguration } from './file-storage-configuration.js';

describe('FileStorageConfiguration', () => {
  it.each([
    { FILE_STORAGE_S3_PUBLIC_ENDPOINT: 'http://public.example.test' },
    { FILE_STORAGE_S3_PUBLIC_ENDPOINT: 'https://user:password@public.example.test' },
    { FILE_STORAGE_S3_ENDPOINT: 'https://storage.example.test?credential=secret' },
    { FILE_STORAGE_S3_BUCKET: '../outside' },
    { FILE_STORAGE_PROVIDER: FileStorageProvider.FILESYSTEM, FILE_STORAGE_FILESYSTEM_ROOT: '/' },
    { FILE_STORAGE_PROVIDER: FileStorageProvider.FILESYSTEM, FILE_STORAGE_FILESYSTEM_ROOT: 'relative/path' },
    { FILE_STORAGE_PROVIDER: 'unsupported' },
  ])('rejects unsafe provider settings: %j', (overrides) => {
    // Arrange + Act + Assert
    expect(() =>
      new FileStorageConfiguration(new AppEnvironment(createAppEnvironmentFixture(overrides))).read(),
    ).toThrow();
  });
  it('normalizes a dedicated filesystem root without requiring object-storage credentials', () => {
    // Arrange + Act + Assert
    expect(
      new FileStorageConfiguration(
        new AppEnvironment({
          FILE_STORAGE_PROVIDER: FileStorageProvider.FILESYSTEM,
          FILE_STORAGE_FILESYSTEM_ROOT: '/data/pleey/objects/',
        }),
      ).read(),
    ).toEqual({ provider: FileStorageProvider.FILESYSTEM, root: '/data/pleey/objects', timeoutMs: 30000 });
  });
});
