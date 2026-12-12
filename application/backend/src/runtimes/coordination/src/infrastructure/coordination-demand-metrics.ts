import { Inject, Injectable } from '@nestjs/common';
import { type BatchObservableCallback, metrics } from '@opentelemetry/api';
import { temporal } from '@temporalio/proto';
import type { NativeConnection, Worker } from '@temporalio/worker';
import {
  type CoordinationRuntimeConfiguration,
  CoordinationRuntimeConfigurationProvider,
} from '../configuration/index.js';

enum CoordinationTaskKind {
  WORKFLOW = 'workflow',
  ACTIVITY = 'activity',
}

/** Version-scoped native queue statistics and current SDK execution slots, without a second task registry. */
@Injectable()
export class CoordinationDemandMetrics {
  private connection?: NativeConnection;
  private worker?: Worker;
  private readonly meter = metrics.getMeter('pleey-coordination');
  private readonly pending = this.meter.createObservableGauge('pleey_coordination_pending_tasks');
  private readonly occupied = this.meter.createObservableGauge('pleey_coordination_occupied_slots');
  private readonly capacity = this.meter.createObservableGauge('pleey_coordination_slot_capacity');
  private readonly observedAt = this.meter.createObservableGauge('pleey_coordination_observed_at_seconds');
  private readonly instruments = [this.pending, this.occupied, this.capacity, this.observedAt];
  constructor(
    @Inject(CoordinationRuntimeConfigurationProvider) private readonly configuration: CoordinationRuntimeConfiguration,
  ) {}
  private readonly observe: BatchObservableCallback = async (result) => {
    const identity = this.configuration.autoscalingIdentity;
    const worker = this.worker;
    const connection = this.connection;
    if (!identity || !connection || !worker || worker.getState() !== 'RUNNING') return;
    const config = this.configuration.connection;
    try {
      const response = await connection.withDeadline(Date.now() + 2000, () =>
        connection.workflowService.describeWorkerDeploymentVersion({
          namespace: config.namespace,
          deploymentVersion: { deploymentName: config.deploymentName, buildId: config.buildId },
          reportTaskQueueStats: true,
        }),
      );
      const queues = response.versionTaskQueues.filter((queue) => queue.name === config.taskQueue);
      const workflow = queues.find(
        (queue) => queue.type === temporal.api.enums.v1.TaskQueueType.TASK_QUEUE_TYPE_WORKFLOW,
      );
      const activity = queues.find(
        (queue) => queue.type === temporal.api.enums.v1.TaskQueueType.TASK_QUEUE_TYPE_ACTIVITY,
      );
      const workflowPending = Number(workflow?.stats?.approximateBacklogCount ?? Number.NaN);
      const activityPending = Number(activity?.stats?.approximateBacklogCount ?? Number.NaN);
      if (![workflowPending, activityPending].every((count) => Number.isSafeInteger(count) && count >= 0)) return;
      const status = worker.getStatus();
      if (status.runState !== 'RUNNING') return;
      const labels = {
        ...identity,
        temporal_namespace: config.namespace,
        temporal_worker_deployment_name: config.deploymentName.replace('/', '_'),
        temporal_worker_build_id: config.buildId,
      };
      for (const observation of [
        {
          kind: CoordinationTaskKind.WORKFLOW,
          pending: workflowPending,
          occupied: status.numInFlightWorkflowActivations,
          capacity: this.configuration.workflowConcurrency,
        },
        {
          kind: CoordinationTaskKind.ACTIVITY,
          pending: activityPending,
          occupied: status.numInFlightNonLocalActivities,
          capacity: this.configuration.activityConcurrency,
        },
      ]) {
        const attributes = { ...labels, task_type: observation.kind };
        result.observe(this.pending, observation.pending, attributes);
        result.observe(this.occupied, observation.occupied, attributes);
        result.observe(this.capacity, observation.capacity, attributes);
        result.observe(this.observedAt, Date.now() / 1000, attributes);
      }
    } catch {
      // Missing/partial observations are unavailable demand; never refresh their source time or emit zero.
    }
  };
  start(connection: NativeConnection, worker: Worker) {
    this.connection = connection;
    this.worker = worker;
    if (this.configuration.autoscalingIdentity) this.meter.addBatchObservableCallback(this.observe, this.instruments);
  }
  stop() {
    this.meter.removeBatchObservableCallback(this.observe, this.instruments);
    this.connection = undefined;
    this.worker = undefined;
  }
}
