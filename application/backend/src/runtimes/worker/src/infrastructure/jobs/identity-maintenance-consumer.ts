import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import {
  type GuestRetirementOperation,
  MaintainIdentitiesUseCase,
  ProcessIdentityTransferUseCase,
  RetireGuestUseCase,
} from '@pleey/backend-identity/application';
import {
  GUEST_RETIREMENT_QUEUE,
  IDENTITY_MAINTENANCE_QUEUE,
  IDENTITY_TRANSFER_QUEUE,
} from '@pleey/backend-identity/infrastructure';
import { ActiveJobHandlers, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';

@Injectable()
export class IdentityMaintenanceConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stopping = new AbortController();
  private readonly handlers = new ActiveJobHandlers();
  private readonly consumers: { queue: string; id: string }[] = [];

  constructor(
    @Inject(PgBoss) private readonly jobs: PgBoss,
    @Inject(MaintainIdentitiesUseCase) private readonly maintenance: MaintainIdentitiesUseCase,
    @Inject(RetireGuestUseCase) private readonly retirement: RetireGuestUseCase,
    @Inject(ProcessIdentityTransferUseCase) private readonly transfers: ProcessIdentityTransferUseCase,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.consumers.push({
      queue: IDENTITY_MAINTENANCE_QUEUE,
      id: await this.jobs.work<{ version: number }>(
        IDENTITY_MAINTENANCE_QUEUE,
        { batchSize: 1, localConcurrency: 1 },
        async ([job]) => {
          if (job?.data?.version !== 1) throw new OperationalError('UNSUPPORTED_IDENTITY_MAINTENANCE');
          try {
            await this.handlers.run(() =>
              this.maintenance.execute(AbortSignal.any([job.signal, this.stopping.signal])),
            );
          } catch {
            throw new OperationalError('IDENTITY_MAINTENANCE_FAILED');
          }
        },
      ),
    });
    this.consumers.push({
      queue: GUEST_RETIREMENT_QUEUE,
      id: await this.jobs.work<GuestRetirementOperation & { version: number }>(
        GUEST_RETIREMENT_QUEUE,
        { batchSize: 1, localConcurrency: 2 },
        async ([job]) => {
          if (
            job?.data?.version !== 1 ||
            typeof job.data.userId !== 'string' ||
            typeof job.data.operationId !== 'string' ||
            !Number.isSafeInteger(job.data.generation)
          )
            throw new OperationalError('UNSUPPORTED_GUEST_RETIREMENT');
          try {
            await this.handlers.run(() =>
              this.retirement.execute(job.data, AbortSignal.any([job.signal, this.stopping.signal])),
            );
          } catch {
            throw new OperationalError('GUEST_RETIREMENT_FAILED');
          }
        },
      ),
    });
    this.consumers.push({
      queue: IDENTITY_TRANSFER_QUEUE,
      id: await this.jobs.work<{ version: number; transferId: string }>(
        IDENTITY_TRANSFER_QUEUE,
        { batchSize: 1, localConcurrency: 2 },
        async ([job]) => {
          if (job?.data?.version !== 1 || typeof job.data.transferId !== 'string')
            throw new OperationalError('UNSUPPORTED_IDENTITY_TRANSFER');
          try {
            await this.handlers.run(() =>
              this.transfers.execute(job.data.transferId, AbortSignal.any([job.signal, this.stopping.signal])),
            );
          } catch {
            throw new OperationalError('IDENTITY_TRANSFER_FAILED');
          }
        },
      ),
    });
    await this.jobs.schedule(IDENTITY_MAINTENANCE_QUEUE, '*/15 * * * *', { version: 1 }, { singletonKey: 'sweep' });
    await this.jobs.send(IDENTITY_MAINTENANCE_QUEUE, { version: 1 }, { singletonKey: 'sweep' });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping.abort(new Error('WORKER_STOPPING'));
    try {
      await Promise.all(this.consumers.map(({ queue, id }) => this.jobs.offWork(queue, { id, wait: true })));
    } finally {
      await this.handlers.settle();
    }
  }
}
