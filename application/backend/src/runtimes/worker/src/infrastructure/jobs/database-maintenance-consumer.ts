import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { removeExpiredRequestLimits } from '@pleey/backend-database/limits';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { ActiveJobHandlers, DATABASE_MAINTENANCE_QUEUE, PgBoss } from '@pleey/backend-jobs/runtime';
import { PurgePartyReceiptsUseCase } from '@pleey/backend-parties/application';
import { OperationalError } from '@pleey/backend-primitives/errors';

@Injectable()
export class DatabaseMaintenanceConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stopping = new AbortController();
  private readonly handlers = new ActiveJobHandlers();
  private workerId?: string;
  constructor(
    @Inject(PgBoss) private readonly jobs: PgBoss,
    @InjectDrizzle() private readonly database: Database,
    @Inject(PurgePartyReceiptsUseCase) private readonly partyReceipts: PurgePartyReceiptsUseCase,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.workerId = await this.jobs.work<{ version: number }>(
      DATABASE_MAINTENANCE_QUEUE,
      { batchSize: 1, localConcurrency: 1 },
      async ([job]) => {
        if (job?.data?.version !== 1) throw new OperationalError('UNSUPPORTED_DATABASE_MAINTENANCE');
        try {
          await this.handlers.run(async () => {
            for (let batch = 0; batch < 10; batch++) {
              this.stopping.signal.throwIfAborted();
              job.signal.throwIfAborted();
              if ((await removeExpiredRequestLimits(this.database)) < 1000) break;
            }
            await this.partyReceipts.execute(AbortSignal.any([job.signal, this.stopping.signal]));
          });
        } catch {
          throw new OperationalError('DATABASE_MAINTENANCE_FAILED');
        }
      },
    );
    await this.jobs.schedule(DATABASE_MAINTENANCE_QUEUE, '*/15 * * * *', { version: 1 }, { singletonKey: 'sweep' });
    await this.jobs.send(DATABASE_MAINTENANCE_QUEUE, { version: 1 }, { singletonKey: 'sweep' });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping.abort();
    try {
      if (this.workerId) await this.jobs.offWork(DATABASE_MAINTENANCE_QUEUE, { id: this.workerId, wait: true });
    } finally {
      await this.handlers.settle();
    }
  }
}
