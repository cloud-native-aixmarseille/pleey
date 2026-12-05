import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileStorage } from '../composition/create-file-storage.js';
import { FileReference } from '../contracts/value-objects/file-reference.js';
import { FileStorageProvider } from '../infrastructure/file-storage-settings.js';
import type { OpenDalFileStorage } from '../infrastructure/open-dal-file-storage.js';

export class FileStorageFixture {
  readonly reference = new FileReference('staging/019b0123-4567-7890-8123-456789012345');
  readonly bytes = Buffer.from('durable input');
  private constructor(
    readonly directory: string,
    readonly storage: OpenDalFileStorage,
  ) {}

  static async create(): Promise<FileStorageFixture> {
    const directory = await mkdtemp(join(tmpdir(), 'pleey-file-storage-'));
    try {
      return new FileStorageFixture(
        directory,
        await createFileStorage({
          provider: FileStorageProvider.FILESYSTEM,
          root: directory,
          timeoutMs: 1000,
        }),
      );
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  static s3(endpoint: string): Promise<OpenDalFileStorage> {
    return createFileStorage({
      provider: FileStorageProvider.S3,
      timeoutMs: 2000,
      endpoint,
      publicEndpoint: endpoint,
      region: 'us-east-1',
      bucket: 'pleey-media',
      accessKeyId: 'pleey-media-dev',
      secretAccessKey: 'pleey-media-development-secret',
      virtualHostStyle: false,
    });
  }

  async *source(bytes: Uint8Array = this.bytes): AsyncIterable<Uint8Array> {
    yield bytes;
  }
  async content(source: AsyncIterable<Uint8Array>): Promise<Buffer> {
    const chunks: Uint8Array[] = [];
    for await (const chunk of source) chunks.push(chunk);
    return Buffer.concat(chunks);
  }
  async dispose(): Promise<void> {
    await rm(this.directory, { recursive: true, force: true });
  }
}
