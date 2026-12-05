import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ActiveJobHandlers, PgBoss } from '@pleey/backend-jobs/runtime';
import { CleanupMediaAssetsUseCase } from '@pleey/backend-media/application';
import { MEDIA_CLEANUP_QUEUE } from '@pleey/backend-media/infrastructure';
import { OperationalError } from '@pleey/backend-primitives/errors';

@Injectable()
export class MediaCleanupConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stopping = new AbortController();
  private readonly handlers = new ActiveJobHandlers();
  private workerId?: string;
  constructor(
    @Inject(PgBoss) private readonly jobs: PgBoss,
    @Inject(CleanupMediaAssetsUseCase) private readonly cleanup: CleanupMediaAssetsUseCase,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.workerId = await this.jobs.work<{ version: number }>(
      MEDIA_CLEANUP_QUEUE,
      { batchSize: 1, localConcurrency: 1 },
      async ([job]) => {
        if (job?.data?.version !== 1) throw new OperationalError('UNSUPPORTED_MEDIA_CLEANUP');
        try {
          await this.handlers.run(() => this.cleanup.execute(AbortSignal.any([job.signal, this.stopping.signal])));
        } catch {
          throw new OperationalError('MEDIA_CLEANUP_FAILED');
        }
      },
    );
    await this.jobs.schedule(MEDIA_CLEANUP_QUEUE, '* * * * *', { version: 1 }, { singletonKey: 'sweep' });
    await this.jobs.send(MEDIA_CLEANUP_QUEUE, { version: 1 }, { singletonKey: 'sweep' });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping.abort();
    try {
      if (this.workerId) await this.jobs.offWork(MEDIA_CLEANUP_QUEUE, { id: this.workerId, wait: true });
    } finally {
      await this.handlers.settle();
    }
  }
}
