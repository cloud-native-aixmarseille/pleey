import { Global, Module, type ModuleMetadata } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getDrizzleToken } from '@pleey/backend-database/runtime';
import { FileStorageModule, FileStorageProvider } from '@pleey/backend-file-storage/infrastructure';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { CleanupMediaAssetsUseCase, MediaProcessingFiles } from '@pleey/backend-media/application';
import { MediaProcessingModule } from '../composition/media-processing-module.js';
import { WorkerRuntimeModule } from '../composition/worker-runtime-module.js';
import { WorkerQueue } from '../worker-queues.js';
import { MediaPublicationFixture } from './media-publication.fixture.js';

@Global()
@Module({})
class MediaWorkerResources {}
export class MediaWorkerFixture {
  private module?: TestingModule;
  private constructor(readonly media: MediaPublicationFixture) {}
  static async open(serverUrl?: string): Promise<MediaWorkerFixture> {
    return new MediaWorkerFixture(await MediaPublicationFixture.open(serverUrl));
  }
  async start(beforePolling?: (files: MediaProcessingFiles) => void) {
    const module = await this.compile([
      FileStorageModule.register(this.storage()),
      MediaProcessingModule.register({ timeoutMs: 30000, concurrency: 1, memoryLimitMb: 512 }),
    ]);
    beforePolling?.(module.get(MediaProcessingFiles));
    await module.init();
  }
  async stop() {
    await this.module?.close();
    this.module = undefined;
  }
  async maintenance(): Promise<CleanupMediaAssetsUseCase> {
    const module = await this.compile([
      WorkerRuntimeModule.register({
        queues: [WorkerQueue.MAINTENANCE],
        mediaCleanup: true,
        mediaProcessing: null,
        fileStorage: this.storage(),
        email: null,
        mailConcurrency: 1,
      }),
    ]);
    return module.get(CleanupMediaAssetsUseCase);
  }
  private storage() {
    return { provider: FileStorageProvider.FILESYSTEM, root: this.media.files.directory, timeoutMs: 1000 } as const;
  }
  private async compile(imports: ModuleMetadata['imports']) {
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
        ...(imports ?? []),
      ],
    }).compile();
    return this.module;
  }
  async close() {
    try {
      await this.stop();
    } finally {
      await this.media.close();
    }
  }
}
