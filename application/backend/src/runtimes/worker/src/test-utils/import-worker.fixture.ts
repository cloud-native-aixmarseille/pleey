import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getDrizzleToken } from '@pleey/backend-database/runtime';
import {
  FileStorageModule,
  FileStorageProvider,
  fileStagingCleanupQueue,
} from '@pleey/backend-file-storage/infrastructure';
import { importMaintenanceQueue } from '@pleey/backend-games/deployment';
import { ImportSubmissionFixture } from '@pleey/backend-games/testing';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { ImportProcessingModule } from '../composition/import-processing-module.js';
import { FileStagingCleanupConsumer } from '../infrastructure/jobs/file-staging-cleanup-consumer.js';

@Global()
@Module({})
class ImportWorkerResources {}

export class ImportWorkerFixture {
  private module?: TestingModule;
  private constructor(readonly imports: ImportSubmissionFixture) {}
  static async open(serverUrl?: string): Promise<ImportWorkerFixture> {
    return new ImportWorkerFixture(await ImportSubmissionFixture.open(serverUrl));
  }
  async start() {
    await this.imports.jobs.createQueue(importMaintenanceQueue.name, importMaintenanceQueue.options);
    await this.imports.jobs.createQueue(fileStagingCleanupQueue.name, fileStagingCleanupQueue.options);
    this.module = await Test.createTestingModule({
      imports: [
        {
          module: ImportWorkerResources,
          global: true,
          providers: [
            { provide: getDrizzleToken(), useValue: this.imports.games.database },
            { provide: PgBoss, useValue: this.imports.jobs },
          ],
          exports: [getDrizzleToken(), PgBoss],
        },
        FileStorageModule.register({
          provider: FileStorageProvider.FILESYSTEM,
          root: this.imports.files.directory,
          timeoutMs: 1000,
        }),
        ImportProcessingModule.register({ maximumBytes: 1024 * 1024, maximumItems: 1000, concurrency: 1 }),
      ],
      providers: [FileStagingCleanupConsumer],
    }).compile();
    await this.module.init();
  }
  async close() {
    try {
      await this.module?.close();
    } finally {
      await this.imports.close();
    }
  }
}
