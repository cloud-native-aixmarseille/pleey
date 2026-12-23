import { Test, type TestingModule } from '@nestjs/testing';
import type { CoordinationConnectionConfiguration } from '@pleey/backend-configuration';
import { registerDatabase } from '@pleey/backend-database/runtime';
import { JobClientMode, JobModule } from '@pleey/backend-jobs/runtime';
import { COORDINATION_START_QUEUE } from '@pleey/backend-parties/infrastructure';
import { WorkerRuntimeModule } from '../composition/worker-runtime-module.js';
import { WorkerQueue } from '../worker-queues.js';

export class CoordinationRelayFixture {
  private context?: TestingModule;
  async open(databaseUrl: string, connection: CoordinationConnectionConfiguration, persistQueueStats = false) {
    this.context = await Test.createTestingModule({
      imports: [
        registerDatabase({
          connectionString: databaseUrl,
          maxConnections: 3,
          connectionTimeoutMs: 5000,
          statementTimeoutMs: 5000,
        }),
        JobModule.register({
          mode: JobClientMode.WORKER,
          persistQueueStats,
          instanceName: 'relay-qualification',
          requiredQueues: [COORDINATION_START_QUEUE],
        }),
        WorkerRuntimeModule.register({
          queues: [WorkerQueue.COORDINATION],
          email: null,
          mailConcurrency: 1,
          coordination: { connection, concurrency: 2 },
        }),
      ],
    }).compile();
    await this.context.init();
  }
  async close() {
    await this.context?.close();
  }
}
