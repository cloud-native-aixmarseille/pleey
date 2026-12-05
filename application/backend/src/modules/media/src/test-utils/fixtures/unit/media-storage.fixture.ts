import { Buffer } from 'node:buffer';
import { S3Client } from '@aws-sdk/client-s3';
import { type MockInstance, vi } from 'vitest';
import type { ProcessedMedia } from '../../../domain/ports/media-processor.port.js';
import type { MediaStorageConfig } from '../../../infrastructure/media-config.token.js';
import { S3MediaObjectStorage } from '../../../infrastructure/s3-media-object-storage.js';

export class MediaStorageFixture {
  readonly config: MediaStorageConfig = {
    endpoint: 'https://storage.example.test',
    region: 'eu-west-1',
    bucket: 'pleey-media',
    accessKeyId: 'test-media-access',
    secretAccessKey: 'test-media-secret',
    forcePathStyle: true,
    publicBaseUrl: 'https://delivery.example.test:8443/pleey-media',
    accessTtlSeconds: 300,
  };
  readonly processed: ProcessedMedia = {
    content: Buffer.from('optimized'),
    mimeType: 'image/webp',
    extension: 'webp',
    width: 1600,
    height: 900,
    durationSeconds: null,
  };
  readonly send: MockInstance<S3Client['send']> = vi.spyOn(S3Client.prototype, 'send').mockResolvedValue(undefined);
  readonly storage: S3MediaObjectStorage;

  constructor(config: Partial<MediaStorageConfig> = {}) {
    this.storage = new S3MediaObjectStorage({ ...this.config, ...config });
  }

  dispose(): void {
    this.storage.onModuleDestroy();
    this.send.mockRestore();
  }
}
