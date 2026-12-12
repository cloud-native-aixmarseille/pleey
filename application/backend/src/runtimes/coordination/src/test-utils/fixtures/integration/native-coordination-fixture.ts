import { join } from 'node:path';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  CoordinationOperationKind,
  type CoordinationStart,
  type DrainCoordinationActivities,
  PartyTransferState,
} from '@pleey/backend-parties/lifecycle';
import type { AutoscalingObservationIdentity } from '@pleey/backend-telemetry/configuration';
import { Client, Connection, ScheduleNotFoundError, WorkflowNotFoundError } from '@temporalio/client';
import { NativeConnection, Worker } from '@temporalio/worker';
import { CoordinationRuntimeModule } from '../../../composition/coordination-runtime-module.js';
import type { CoordinationRuntimeConfiguration } from '../../../configuration/index.js';
import { CoordinationWorker, CoordinationWorkflowBundleProvider } from '../../../infrastructure/coordination-worker.js';
import { FleetCoordinationActivities } from '../../../infrastructure/fleet-coordination-activities.js';

export class NativeCoordinationFixture {
  readonly deployment: string;
  readonly buildId: string;
  readonly received: CoordinationStart[] = [];
  readonly reconciled: CoordinationStart[] = [];
  private readonly reconciliation = Promise.withResolvers<void>();
  private reconciliationBlocked = false;
  client!: Client;
  connection!: Connection;
  coordinator!: CoordinationWorker;
  private context?: TestingModule;
  private activityConnection?: NativeConnection;
  private activityWorker?: Worker;
  private activitiesRunning?: Promise<void>;
  configuration!: CoordinationRuntimeConfiguration;
  constructor(
    private readonly autoscalingIdentity?: AutoscalingObservationIdentity,
    identity?: { readonly deploymentName: string; readonly buildId: string },
  ) {
    this.deployment = identity?.deploymentName ?? `qualification-${crypto.randomUUID()}`;
    this.buildId = identity?.buildId ?? 'release-one';
  }

  async open(
    address: string,
    fleet?: CoordinationRuntimeConfiguration['fleet'],
    concurrency: Pick<CoordinationRuntimeConfiguration, 'activityConcurrency' | 'workflowConcurrency'> = {
      activityConcurrency: 2,
      workflowConcurrency: 2,
    },
  ) {
    this.configuration = {
      connection: {
        address,
        tls: false,
        namespace: 'phase04',
        deploymentName: this.deployment,
        buildId: this.buildId,
        taskQueue: `${this.deployment}-coordination-v1`,
        preparationTaskQueue: `${this.deployment}-preparation-v1`,
      },
      fleet: fleet ?? { url: 'http://127.0.0.1:1', token: 'unused-private-fleet-configuration-for-this-test' },
      ...concurrency,
      autoscalingIdentity: this.autoscalingIdentity,
    };
    this.connection = await Connection.connect({ address, connectTimeout: '5s' });
    this.client = new Client({ connection: this.connection, namespace: 'phase04' });
    const builder = Test.createTestingModule({ imports: [CoordinationRuntimeModule.register(this.configuration)] });
    if (!fleet)
      builder.overrideProvider(FleetCoordinationActivities).useValue({
        reconcileTransfer: async (operation) => {
          this.reconciled.push(operation);
          if (this.reconciliationBlocked) await this.reconciliation.promise;
        },
        reconcileInstallation: async () => {},
        reconcileDrain: async () => {
          throw new Error('UNEXPECTED_DRAIN_ACTIVITY');
        },
      } satisfies DrainCoordinationActivities);
    this.context = await builder
      .overrideProvider(CoordinationWorkflowBundleProvider)
      .useValue({ codePath: join(__dirname, '../../../../dist/workflows/bundle.cjs') })
      .compile();
    await this.context.init();
    this.coordinator = this.context.get(CoordinationWorker);
    if (!fleet) {
      this.activityConnection = await NativeConnection.connect({ address });
      this.activityWorker = await Worker.create({
        connection: this.activityConnection,
        namespace: 'phase04',
        taskQueue: this.configuration.connection.preparationTaskQueue,
        activities: {
          prepareTransfer: async (operation: CoordinationStart) => {
            this.received.push(operation);
            if (this.received.length === 1) throw new Error('SYNTHETIC_TRANSIENT_ACTIVITY_FAILURE');
            return { state: PartyTransferState.PREPARED };
          },
          advanceTransfer: async () => ({ state: PartyTransferState.COMPLETED }),
        },
        maxConcurrentActivityTaskExecutions: 1,
        shutdownGraceTime: '1s',
        shutdownForceTime: '5s',
      });
      this.activitiesRunning = this.activityWorker.run();
    }
    return this;
  }
  async activateVersion() {
    await this.connection.workflowService.setWorkerDeploymentCurrentVersion({
      namespace: 'phase04',
      deploymentName: this.deployment,
      buildId: this.buildId,
      identity: 'pleey-native-qualification',
    });
  }
  blockReconciliation() {
    this.reconciliationBlocked = true;
  }
  releaseReconciliation() {
    this.reconciliation.resolve();
  }
  operation(): CoordinationStart {
    return {
      version: 1,
      kind: CoordinationOperationKind.TRANSFER,
      installationId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
    };
  }
  async deleteSchedule() {
    try {
      await this.client.schedule.getHandle(`pleey-${this.deployment}-reconcile-v1`).delete();
    } catch (error) {
      if (!(error instanceof ScheduleNotFoundError)) throw error;
    }
  }
  async terminateOwnedWorkflows() {
    for await (const workflow of this.client.workflow.list({
      query: `TaskQueue = '${this.configuration.connection.taskQueue}' AND ExecutionStatus = 'Running'`,
    })) {
      try {
        await this.client.workflow.getHandle(workflow.workflowId, workflow.runId).terminate('Test teardown');
      } catch (error) {
        if (!(error instanceof WorkflowNotFoundError)) throw error;
      }
    }
  }
  async close() {
    this.releaseReconciliation();
    try {
      await this.context?.close();
    } finally {
      if (this.activityWorker?.getState() === 'RUNNING') this.activityWorker.shutdown();
      await this.activitiesRunning;
      await this.activityConnection?.close();
      await this.connection?.close();
    }
  }
}
