import type { CoordinationConnectionConfiguration } from '@pleey/backend-configuration';
import { CoordinationWorkflow } from '@pleey/backend-parties/lifecycle';
import {
  Client,
  Connection,
  ScheduleAlreadyRunning,
  type ScheduleOptions,
  ScheduleOverlapPolicy,
} from '@temporalio/client';

export class TemporalReconciliationSchedule {
  private connection?: Connection;
  constructor(
    private readonly configuration: CoordinationConnectionConfiguration,
    private readonly intervalMs: number,
  ) {}
  async start(installationId: string): Promise<void> {
    const config = this.configuration;
    this.connection ??= await Connection.connect({
      address: config.address,
      tls: config.tls,
      apiKey: config.apiKey,
      connectTimeout: '5s',
    });
    const client = new Client({ connection: this.connection, namespace: config.namespace });
    // The deployment identity survives a database restore. Update its action to the new
    // installation epoch instead of leaving an obsolete schedule running beside it.
    const scheduleId = `pleey-${config.deploymentName}-reconcile-v1`;
    const specification = {
      spec: { intervals: [{ every: this.intervalMs }] },
      action: {
        type: 'startWorkflow' as const,
        workflowType: CoordinationWorkflow.RECONCILE,
        taskQueue: config.taskQueue,
        args: [installationId],
        workflowExecutionTimeout: '2m',
      },
      policies: { overlap: ScheduleOverlapPolicy.SKIP, catchupWindow: '1m', pauseOnFailure: false },
    } satisfies Omit<ScheduleOptions, 'scheduleId'>;
    try {
      await this.connection.withDeadline(Date.now() + 5000, () =>
        client.schedule.create({ scheduleId, ...specification, state: { triggerImmediately: true } }),
      );
    } catch (error) {
      if (!(error instanceof ScheduleAlreadyRunning)) throw error;
      await this.connection.withDeadline(Date.now() + 5000, () =>
        client.schedule.getHandle(scheduleId).update((current) => ({ ...specification, state: current.state })),
      );
    }
  }
  async stop() {
    await this.connection?.close();
    this.connection = undefined;
  }
}
