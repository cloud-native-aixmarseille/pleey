import { type Database } from '@pleey/backend-database/runtime';
import { stagedFiles } from '@pleey/backend-database/schema';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { eq } from 'drizzle-orm';
import type { StoredFile } from '../contracts/file-storage.js';
import { DrizzleFileStaging } from '../infrastructure/drizzle-file-staging.js';
import { FileStorageFixture } from './file-storage.fixture.js';

export class FileStagingFixture {
  readonly staging: DrizzleFileStaging;
  private constructor(
    private readonly native: NativeDatabaseFixture,
    readonly database: Database,
    readonly files: FileStorageFixture,
  ) {
    this.staging = new DrizzleFileStaging(database, files.storage);
  }

  static async open(serverUrl?: string): Promise<FileStagingFixture> {
    const native = new NativeDatabaseFixture();
    const files = await FileStorageFixture.create();
    try {
      return new FileStagingFixture(native, await native.open(serverUrl), files);
    } catch (error) {
      await files.dispose();
      await native.close();
      throw error;
    }
  }

  upload(): Promise<StoredFile> {
    return this.staging.upload(this.files.source(), { maximumBytes: 100, contentType: 'text/plain' });
  }

  async expire(file: StoredFile): Promise<void> {
    await this.database
      .update(stagedFiles)
      .set({ expiresAt: new Date(0) })
      .where(eq(stagedFiles.reference, file.reference.value));
  }

  async close(): Promise<void> {
    try {
      await this.native.close();
    } finally {
      await this.files.dispose();
    }
  }
}
