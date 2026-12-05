import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { type PasswordResetDeliveryJob, SendPasswordResetUseCase } from '@pleey/backend-identity/application';
import { PASSWORD_RESET_DELIVERY_QUEUE } from '@pleey/backend-identity/infrastructure';
import { ActiveJobHandlers, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';

export const MailConcurrencyProvider = Symbol('MailConcurrency');

@Injectable()
export class PasswordResetConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stopping = new AbortController();
  private readonly handlers = new ActiveJobHandlers();
  private workerId?: string;

  constructor(
    @Inject(PgBoss) private readonly jobs: PgBoss,
    @Inject(SendPasswordResetUseCase) private readonly send: SendPasswordResetUseCase,
    @Inject(MailConcurrencyProvider) private readonly concurrency: number,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.workerId = await this.jobs.work<PasswordResetDeliveryJob>(
      PASSWORD_RESET_DELIVERY_QUEUE,
      {
        batchSize: 1,
        localConcurrency: this.concurrency,
      },
      async ([job]) => {
        if (job?.data?.version !== 1 || typeof job.data.deliveryId !== 'string')
          throw new OperationalError('UNSUPPORTED_RECOVERY_DELIVERY');
        try {
          await this.handlers.run(() =>
            this.send.execute(job.data.deliveryId, AbortSignal.any([job.signal, this.stopping.signal])),
          );
        } catch {
          // pg-boss persists failure diagnostics. Keep SMTP recipients and native credentials out of them.
          throw new OperationalError('PASSWORD_RESET_DELIVERY_FAILED');
        }
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping.abort(new Error('WORKER_STOPPING'));
    try {
      if (this.workerId) await this.jobs.offWork(PASSWORD_RESET_DELIVERY_QUEUE, { id: this.workerId, wait: true });
    } finally {
      await this.handlers.settle();
    }
  }
}
