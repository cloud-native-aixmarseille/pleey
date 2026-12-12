import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { CoordinationConnectionConfiguration } from '@pleey/backend-configuration';
import { ActiveJobHandlers, JobState, PgBoss } from '@pleey/backend-jobs/runtime';
import { PartyCoordinationDelivery } from '@pleey/backend-parties/application';
import { COORDINATION_START_QUEUE } from '@pleey/backend-parties/infrastructure';
import {
  CoordinationOperationKind,
  type CoordinationStart,
  CoordinationWorkflow,
  type CoordinationWorkflowInput,
} from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { Client, Connection } from '@temporalio/client';
import { WorkflowIdConflictPolicy, WorkflowIdReusePolicy } from '@temporalio/common';
import { validate as isUuid } from 'uuid';

export interface CoordinationRelayConfiguration {
  readonly connection: CoordinationConnectionConfiguration;
  readonly concurrency: number;
}
export const CoordinationRelayConfigurationProvider = Symbol('CoordinationRelayConfiguration');

@Injectable()
export class TemporalStartDelivery implements OnApplicationBootstrap, OnModuleDestroy {
  private connection?: Connection;
  private client?: Client;
  private consumerId?: string;
  private readonly stopping = new AbortController();
  private readonly handlers = new ActiveJobHandlers();
  constructor(
    @Inject(CoordinationRelayConfigurationProvider) private readonly configuration: CoordinationRelayConfiguration,
    @Inject(PgBoss) private readonly jobs: PgBoss,
    private readonly delivery: PartyCoordinationDelivery,
  ) {}

  async onApplicationBootstrap() {
    const config = this.configuration.connection;
    this.connection = await Connection.connect({
      address: config.address,
      tls: config.tls,
      apiKey: config.apiKey,
      connectTimeout: '5s',
    });
    this.client = new Client({ connection: this.connection, namespace: config.namespace });
    this.consumerId = await this.jobs.work<CoordinationStart>(
      COORDINATION_START_QUEUE,
      {
        batchSize: 2,
        burstWhenBatchFull: true,
        perJobResults: true,
        localConcurrency: this.configuration.concurrency,
        pollingIntervalSeconds: 0.5,
      },
      async (jobs) => {
        const results = [];
        // Each native consumer processes its bounded batch sequentially. The configured
        // concurrency remains the number of simultaneous starts, including during bursts.
        for (const job of jobs) {
          try {
            if (
              job.data?.version !== 1 ||
              !Object.values(CoordinationOperationKind).includes(job.data.kind) ||
              !isUuid(job.data.installationId) ||
              !isUuid(job.data.operationId)
            )
              throw new OperationalError('INVALID_COORDINATION_DELIVERY');
            await this.handlers.run(() => this.execute(job.data, AbortSignal.any([job.signal, this.stopping.signal])));
            results.push({ id: job.id, status: JobState.completed });
          } catch {
            results.push({
              id: job.id,
              status: JobState.failed,
              output: { code: 'COORDINATION_START_DELIVERY_FAILED' },
            });
          }
        }
        return results;
      },
    );
  }

  async execute(operation: CoordinationStart, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    if ((await this.delivery.read(operation)).terminal) return;
    if (!this.connection || !this.client) throw new OperationalError('COORDINATION_CLIENT_UNAVAILABLE');
    const input: CoordinationWorkflowInput = {
      operation,
      preparationTaskQueue: this.configuration.connection.preparationTaskQueue,
    };
    const client = this.client;
    const connection = this.connection;
    await connection.withAbortSignal(signal, () =>
      connection.withDeadline(Date.now() + 5000, () =>
        client.workflow.start(
          operation.kind === CoordinationOperationKind.DRAIN
            ? CoordinationWorkflow.DRAIN
            : CoordinationWorkflow.TRANSFER,
          {
            workflowId: `pleey-${operation.installationId}-${operation.kind}-${operation.operationId}`,
            taskQueue: this.configuration.connection.taskQueue,
            args: [input],
            workflowIdConflictPolicy: WorkflowIdConflictPolicy.USE_EXISTING,
            workflowIdReusePolicy: WorkflowIdReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
            workflowExecutionTimeout: '15m',
          },
        ),
      ),
    );
    // A reply lost after server acceptance repeats the same native workflow identity.
    // A reply lost after this write repeats the retained application operation.
    await this.delivery.accepted(operation);
  }

  async onModuleDestroy() {
    this.stopping.abort();
    try {
      if (this.consumerId) await this.jobs.offWork(COORDINATION_START_QUEUE, { id: this.consumerId, wait: true });
    } finally {
      await this.handlers.settle();
      await this.connection?.close();
    }
  }
}
