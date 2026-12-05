import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ActiveJobHandlers, type PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';

interface SubmissionConsumerConfiguration {
  readonly queue: string;
  readonly failureQueue: string;
  readonly maintenanceQueue: string;
  readonly concurrency: number;
  readonly process: (id: string, signal: AbortSignal) => Promise<void>;
  readonly fail: (id: string) => Promise<void>;
  readonly reconcile: (signal: AbortSignal) => Promise<void>;
}
export class SubmissionConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stopping = new AbortController();
  private readonly handlers = new ActiveJobHandlers();
  private readonly workers = new Map<string, string>();
  constructor(
    private readonly jobs: PgBoss,
    private readonly configuration: SubmissionConsumerConfiguration,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    for (const queue of [this.configuration.queue, this.configuration.failureQueue]) {
      const worker = await this.jobs.work<{ version: number; submissionId: string }>(
        queue,
        { batchSize: 1, localConcurrency: queue === this.configuration.queue ? this.configuration.concurrency : 1 },
        async ([job]) => {
          if (job?.data?.version !== 1 || typeof job.data.submissionId !== 'string')
            throw new OperationalError('INVALID_SUBMISSION_JOB');
          try {
            const id = job.data.submissionId;
            await this.handlers.run(() =>
              queue === this.configuration.failureQueue
                ? this.configuration.fail(id)
                : this.configuration.process(id, AbortSignal.any([job.signal, this.stopping.signal])),
            );
          } catch {
            throw new OperationalError('SUBMISSION_PROCESSING_OPERATION_FAILED');
          }
        },
      );
      this.workers.set(queue, worker);
    }
    this.workers.set(
      this.configuration.maintenanceQueue,
      await this.jobs.work<{ version: number }>(
        this.configuration.maintenanceQueue,
        { batchSize: 1, localConcurrency: 1 },
        async ([job]) => {
          if (job?.data?.version !== 1) throw new OperationalError('INVALID_SUBMISSION_MAINTENANCE_JOB');
          try {
            await this.handlers.run(() =>
              this.configuration.reconcile(AbortSignal.any([job.signal, this.stopping.signal])),
            );
          } catch {
            throw new OperationalError('SUBMISSION_DELIVERY_RECOVERY_FAILED');
          }
        },
      ),
    );
    await this.jobs.schedule(
      this.configuration.maintenanceQueue,
      '*/15 * * * *',
      { version: 1 },
      { singletonKey: 'sweep' },
    );
    await this.jobs.send(this.configuration.maintenanceQueue, { version: 1 }, { singletonKey: 'sweep' });
  }
  async onModuleDestroy(): Promise<void> {
    this.stopping.abort();
    try {
      for (const [queue, id] of this.workers) await this.jobs.offWork(queue, { id, wait: true });
    } finally {
      await this.handlers.settle();
    }
  }
}
