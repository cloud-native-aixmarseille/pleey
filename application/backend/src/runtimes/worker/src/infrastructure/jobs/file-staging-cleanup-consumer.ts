import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { DrizzleFileStaging, FILE_STAGING_CLEANUP_QUEUE } from '@pleey/backend-file-storage/infrastructure';
import { ActiveJobHandlers, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';

@Injectable()
export class FileStagingCleanupConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stopping = new AbortController();
  private readonly handlers = new ActiveJobHandlers();
  private workerId?: string;
  constructor(
    @Inject(PgBoss) private readonly jobs: PgBoss,
    private readonly staging: DrizzleFileStaging,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.workerId = await this.jobs.work<{ version: number }>(
      FILE_STAGING_CLEANUP_QUEUE,
      { batchSize: 1, localConcurrency: 1 },
      async ([job]) => {
        if (job?.data?.version !== 1) throw new OperationalError('UNSUPPORTED_FILE_STAGING_CLEANUP');
        try {
          await this.handlers.run(() => this.staging.cleanup(AbortSignal.any([job.signal, this.stopping.signal])));
        } catch {
          throw new OperationalError('FILE_STAGING_CLEANUP_FAILED');
        }
      },
    );
    await this.jobs.schedule(FILE_STAGING_CLEANUP_QUEUE, '* * * * *', { version: 1 }, { singletonKey: 'sweep' });
    await this.jobs.send(FILE_STAGING_CLEANUP_QUEUE, { version: 1 }, { singletonKey: 'sweep' });
  }
  async onModuleDestroy(): Promise<void> {
    this.stopping.abort();
    try {
      if (this.workerId) await this.jobs.offWork(FILE_STAGING_CLEANUP_QUEUE, { id: this.workerId, wait: true });
    } finally {
      await this.handlers.settle();
    }
  }
}
