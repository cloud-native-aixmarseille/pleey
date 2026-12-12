import { Logger } from '@nestjs/common';
import { AdvancePartyTransferUseCase } from '@pleey/backend-parties/application';
import { CoordinationOperationKind } from '@pleey/backend-parties/lifecycle';
import { SdkLogWriter } from '@pleey/backend-telemetry/logger';
import { DefaultLogger, NativeConnection, Runtime, Worker } from '@temporalio/worker';
import { z } from 'zod';
import { DistributedRealtime } from './distributed-realtime.js';

const operationSchema = z.strictObject({
  version: z.literal(1),
  kind: z.literal(CoordinationOperationKind.TRANSFER),
  installationId: z.uuid(),
  operationId: z.uuid(),
});

export class RealtimePreparationWorker {
  private readonly logger = new Logger(RealtimePreparationWorker.name);
  private connection?: NativeConnection;
  private worker?: Worker;
  private running?: Promise<void>;
  private transition: Promise<void> = Promise.resolve();
  private stopping = false;
  constructor(
    private readonly distributed: DistributedRealtime,
    private readonly advance: AdvancePartyTransferUseCase,
  ) {}

  synchronize(): Promise<void> {
    this.transition = this.transition
      .catch(() => {})
      .then(async () => {
        await this.distributed.refresh();
        if (this.stopping || !this.distributed.acceptsPlacement) {
          await this.stopConsumer();
          return;
        }
        if (this.worker?.getState() === 'RUNNING') return;
        await this.stopConsumer();
        const config = this.distributed.configuration;
        Runtime.defaultOptions = {
          logger: new DefaultLogger('INFO', new SdkLogWriter().write),
          telemetryOptions: { logging: { filter: { core: 'WARN', other: 'WARN' }, forward: {} } },
          shutdownSignals: [],
        };
        this.connection = await NativeConnection.connect({
          address: config.coordination.address,
          tls: config.coordination.tls,
          apiKey: config.coordination.apiKey,
        });
        const execute = async (input: unknown) => {
          const operation = operationSchema.parse(input);
          await this.distributed.refresh();
          if (operation.installationId !== this.distributed.installationId || !this.distributed.acceptsPlacement)
            throw new Error('PREPARATION_WORKER_UNAVAILABLE');
          const transfer = await this.advance.execute(operation);
          // Workflows advance from durable operation state. Controller proofs and
          // participant facts stay in the application store, not every activity history payload.
          return { state: transfer.state };
        };
        this.worker = await Worker.create({
          connection: this.connection,
          namespace: config.coordination.namespace,
          taskQueue: config.coordination.preparationTaskQueue,
          activities: { prepareTransfer: execute, advanceTransfer: execute },
          maxConcurrentActivityTaskExecutions: config.preparationConcurrency,
          shutdownGraceTime: '10s',
          shutdownForceTime: '15s',
        });
        this.running = this.worker.run().catch(() => this.logger.error('PREPARATION_WORKER_FAILED'));
      });
    return this.transition;
  }
  async stop() {
    this.stopping = true;
    await this.transition.catch(() => {});
    await this.stopConsumer();
  }
  private async stopConsumer() {
    if (this.worker?.getState() === 'RUNNING') this.worker.shutdown();
    await this.running;
    this.worker = undefined;
    this.running = undefined;
    await this.connection?.close();
    this.connection = undefined;
  }
}
