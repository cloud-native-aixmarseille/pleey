import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getDrizzleToken } from '@pleey/backend-database/runtime';
import { FileStorageModule, FileStorageProvider } from '@pleey/backend-file-storage/infrastructure';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { MediaProcessingFixture } from '@pleey/backend-media/testing';
import { MediaProcessingModule } from '../composition/media-processing-module.js';

@Global()
@Module({})
class MediaWorkerResources {}
export class MediaWorkerFixture {
  private module?: TestingModule;
  private constructor(readonly media: MediaProcessingFixture) {}
  static async open(serverUrl?: string): Promise<MediaWorkerFixture> {
    return new MediaWorkerFixture(await MediaProcessingFixture.open(serverUrl));
  }
  async start() {
    this.module = await Test.createTestingModule({
      imports: [
        {
          module: MediaWorkerResources,
          global: true,
          providers: [
            { provide: getDrizzleToken(), useValue: this.media.database },
            { provide: PgBoss, useValue: this.media.jobs },
          ],
          exports: [getDrizzleToken(), PgBoss],
        },
        FileStorageModule.register({
          provider: FileStorageProvider.FILESYSTEM,
          root: this.media.files.directory,
          timeoutMs: 1000,
        }),
        MediaProcessingModule.register({ timeoutMs: 30000, concurrency: 1, memoryLimitMb: 512 }),
      ],
    }).compile();
    await this.module.init();
  }
  async close() {
    try {
      await this.module?.close();
    } finally {
      await this.media.close();
    }
  }
}
