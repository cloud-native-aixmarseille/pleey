import type { CoordinationConnectionConfiguration } from '@pleey/backend-configuration';
import { Client, Connection, ScheduleNotFoundError, WorkflowNotFoundError } from '@temporalio/client';
import { TemporalReconciliationSchedule } from '../infrastructure/temporal-reconciliation-schedule.js';

export class TemporalScheduleFixture {
  readonly deployment = `schedule-qualification-${crypto.randomUUID()}`;
  readonly scheduleId = `pleey-${this.deployment}-reconcile-v1`;
  private connection?: Connection;
  client!: Client;
  schedule!: TemporalReconciliationSchedule;
  configuration!: CoordinationConnectionConfiguration;

  async open(address: string) {
    this.configuration = {
      address,
      namespace: 'phase04',
      tls: false,
      deploymentName: this.deployment,
      buildId: 'schedule-qualification',
      taskQueue: `${this.deployment}-coordination-v1`,
      preparationTaskQueue: `${this.deployment}-preparation-v1`,
    };
    this.connection = await Connection.connect({ address, connectTimeout: '5s' });
    this.client = new Client({ connection: this.connection, namespace: this.configuration.namespace });
    this.schedule = new TemporalReconciliationSchedule(this.configuration, 60000);
  }

  async close() {
    try {
      await this.client?.schedule
        .getHandle(this.scheduleId)
        .delete()
        .catch((error: unknown) => {
          if (!(error instanceof ScheduleNotFoundError)) throw error;
        });
      if (this.client) {
        for await (const workflow of this.client.workflow.list({
          query: `TaskQueue = '${this.configuration.taskQueue}' AND ExecutionStatus = 'Running'`,
        })) {
          await this.client.workflow
            .getHandle(workflow.workflowId, workflow.runId)
            .terminate('Test teardown')
            .catch((error: unknown) => {
              if (!(error instanceof WorkflowNotFoundError)) throw error;
            });
        }
      }
    } finally {
      await this.schedule?.stop();
      await this.connection?.close();
    }
  }
}
