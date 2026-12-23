import assert from 'node:assert/strict';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ProcessReadinessProvider } from '@pleey/backend-bootstrap/contracts';
import { type PostgresDatabase, registerDatabase } from '@pleey/backend-database/runtime';
import { JobClientMode, JobModule } from '@pleey/backend-jobs/runtime';
import { COORDINATION_START_QUEUE } from '@pleey/backend-parties/infrastructure';
import { type WorkerInstance, WorkerRemovalIntent } from '@pleey/backend-parties/lifecycle';
import type { ComposeFleetConfiguration, FleetRuntimeConfiguration } from '../configuration/index.js';
import { FleetReconciliationRunner } from '../infrastructure/fleet-reconciliation-runner.js';
import { NativeFleetPlatform, type NativeWorkerTarget } from '../infrastructure/platform/native-fleet-platform.js';
import { FileWorkerRoutes } from '../infrastructure/routing/file-worker-routes.js';
import { createFleetRuntime } from '../runtime.js';

/** Replaces platform inventory/exec only. HTTP control, routes and reconciliation stay real. */
export interface FleetTestProcess {
  readonly platformReference: string;
  readonly isRunning: boolean;
  readonly realtimePort: number;
  inspect(): Promise<unknown>;
  control(input: object): Promise<unknown>;
}

class ProcessFleetPlatform extends NativeFleetPlatform {
  constructor(
    private readonly configuration: FleetRuntimeConfiguration & { platform: ComposeFleetConfiguration },
    private readonly processes: readonly FleetTestProcess[],
  ) {
    super();
  }
  async list(): Promise<readonly NativeWorkerTarget[]> {
    return this.processes
      .filter((process) => process.isRunning)
      .map((process) => ({
        reference: process.platformReference,
        name: process.platformReference,
        address: '127.0.0.1',
        removal: WorkerRemovalIntent.UNSPECIFIED,
      }));
  }
  private process(target: NativeWorkerTarget) {
    const process = this.processes.find(
      (process) => process.platformReference === target.reference && process.isRunning,
    );
    if (!process) throw new Error('TEST_PROCESS_NOT_RUNNING');
    return process;
  }
  async invoke(target: NativeWorkerTarget, command: readonly string[]) {
    const process = this.process(target);
    if (command[2] === 'inspect') return process.inspect();
    if (command[2] !== 'lifecycle' || !command[3]) throw new Error('UNEXPECTED_TEST_WORKER_COMMAND');
    return process.control(JSON.parse(command[3]));
  }
  async publishRoute(target: NativeWorkerTarget, worker: WorkerInstance) {
    await new FileWorkerRoutes({ ...this.configuration, realtimePort: this.process(target).realtimePort }).publish(
      target,
      worker,
    );
  }
  async removeRoute(worker: WorkerInstance) {
    await new FileWorkerRoutes(this.configuration).remove(worker);
  }
  async prepareRemoval() {
    return null;
  }
  async rearmRemoval() {
    return true;
  }
  async releaseRemoval() {}
  async watch() {}
  async stop() {}
}

export class ProcessFleetFixture {
  private application?: INestApplication;
  private database?: PostgresDatabase;
  async open(
    databaseUrl: string,
    configuration: FleetRuntimeConfiguration & { platform: ComposeFleetConfiguration },
    processes: readonly FleetTestProcess[],
  ) {
    const runtime = createFleetRuntime(configuration);
    const context = await Test.createTestingModule({
      providers: [
        {
          provide: ProcessReadinessProvider,
          inject: [FleetReconciliationRunner],
          useFactory: (runner: FleetReconciliationRunner) => ({ isReady: () => runner.isReady }),
        },
      ],
      imports: [
        registerDatabase(
          {
            connectionString: databaseUrl,
            maxConnections: 6,
            connectionTimeoutMs: 5000,
            statementTimeoutMs: 5000,
          },
          async (database) => {
            this.database = database;
          },
        ),
        JobModule.register({
          mode: JobClientMode.PRODUCER,
          instanceName: 'fleet-qualification',
          requiredQueues: [COORDINATION_START_QUEUE],
        }),
        runtime.module,
      ],
    })
      .overrideProvider(NativeFleetPlatform)
      .useValue(new ProcessFleetPlatform(configuration, processes))
      .compile();
    assert(runtime.http);
    this.application = context.createNestApplication(runtime.http.adapter, {
      logger: ['error', 'warn'],
      bodyParser: runtime.http.bodyParser,
    });
    runtime.http.configure(this.application);
    await this.application.listen(configuration.port, '127.0.0.1');
    return this.application.getUrl();
  }
  async close() {
    try {
      await this.application?.close();
    } finally {
      if (this.database && !this.database.$client.ending && !this.database.$client.ended)
        await this.database.$client.end();
    }
  }
}
