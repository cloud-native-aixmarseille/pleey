import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { SdkLogWriter } from '@pleey/backend-telemetry/logger';
import { VersioningBehavior } from '@temporalio/common';
import { DefaultLogger, NativeConnection, Runtime, Worker, type WorkflowBundlePath } from '@temporalio/worker';
import {
  type CoordinationRuntimeConfiguration,
  CoordinationRuntimeConfigurationProvider,
} from '../configuration/index.js';
import { CoordinationDemandMetrics } from './coordination-demand-metrics.js';
import { FleetCoordinationActivities } from './fleet-coordination-activities.js';
export const CoordinationWorkflowBundleProvider = Symbol('CoordinationWorkflowBundle');

@Injectable()
export class CoordinationWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CoordinationWorker.name);
  private connection?: NativeConnection;
  private worker?: Worker;
  private running?: Promise<void>;
  private failed = false;
  constructor(
    @Inject(CoordinationRuntimeConfigurationProvider) private readonly configuration: CoordinationRuntimeConfiguration,
    private readonly activities: FleetCoordinationActivities,
    private readonly metrics: CoordinationDemandMetrics,
    @Inject(CoordinationWorkflowBundleProvider) private readonly bundle: WorkflowBundlePath,
  ) {}
  get isReady() {
    return !this.failed && this.worker?.getState() === 'RUNNING';
  }
  async onApplicationBootstrap() {
    const config = this.configuration.connection;
    Runtime.defaultOptions = {
      logger: new DefaultLogger('INFO', new SdkLogWriter().write),
      telemetryOptions: { logging: { filter: { core: 'WARN', other: 'WARN' }, forward: {} } },
      shutdownSignals: [],
    };
    this.connection = await NativeConnection.connect({
      address: config.address,
      tls: config.tls,
      apiKey: config.apiKey,
    });
    this.worker = await Worker.create({
      connection: this.connection,
      namespace: config.namespace,
      taskQueue: config.taskQueue,
      workerDeploymentOptions: {
        version: { deploymentName: config.deploymentName, buildId: config.buildId },
        useWorkerVersioning: true,
        defaultVersioningBehavior: VersioningBehavior.PINNED,
      },
      workflowBundle: this.bundle,
      activities: {
        reconcileTransfer: this.activities.reconcileTransfer.bind(this.activities),
        reconcileDrain: this.activities.reconcileDrain.bind(this.activities),
        reconcileInstallation: this.activities.reconcileInstallation.bind(this.activities),
      },
      maxConcurrentActivityTaskExecutions: this.configuration.activityConcurrency,
      maxConcurrentWorkflowTaskExecutions: this.configuration.workflowConcurrency,
      maxCachedWorkflows: 256,
      shutdownGraceTime: '15s',
      shutdownForceTime: '20s',
    });
    this.running = this.worker.run().catch(() => {
      this.failed = true;
      this.logger.error('COORDINATION_WORKER_FAILED');
    });
    this.metrics.start(this.connection, this.worker);
  }
  async onModuleDestroy() {
    this.metrics.stop();
    const state = this.worker?.getState();
    if (state === 'RUNNING') this.worker?.shutdown();
    await this.running;
    await this.connection?.close();
  }
}
