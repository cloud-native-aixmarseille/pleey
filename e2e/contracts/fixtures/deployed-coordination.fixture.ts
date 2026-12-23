import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CoordinationWorkflow } from "@pleey/backend-parties/lifecycle";
import { Client, Connection, type WorkflowHandle } from "@temporalio/client";

/** Native client for the explicit disposable deployment; no test-only workflow implementation. */
export class DeployedCoordinationFixture {
  private connection?: Connection;
  private client?: Client;
  private readonly operations: WorkflowHandle[] = [];

  async open(address: string, namespace: string) {
    await this.disconnect();
    this.connection = await Connection.connect({ address, connectTimeout: 10000 });
    this.client = new Client({ connection: this.connection, namespace });
  }

  async reconcile(installationId: string, deploymentName: string, workflowExecutionTimeout = 480000) {
    assert(this.client && this.connection);
    const client = this.client;
    const operation = await this.connection.withDeadline(Date.now() + 10000, () =>
      client.workflow.start(CoordinationWorkflow.RECONCILE, {
        workflowId: `release-qualification-${randomUUID()}`,
        taskQueue: `${deploymentName}-coordination-v1`,
        args: [installationId],
        workflowExecutionTimeout,
      }),
    );
    this.operations.push(operation);
    return operation;
  }

  async describe(operation: WorkflowHandle) {
    assert(this.connection && this.client);
    const client = this.client;
    return this.connection.withDeadline(Date.now() + 10000, () =>
      client.workflow.getHandle(operation.workflowId).describe(),
    );
  }

  async currentBuild(deploymentName: string) {
    assert(this.client && this.connection);
    const client = this.client;
    const connection = this.connection;
    const description = await this.connection.withDeadline(Date.now() + 10000, () =>
      connection.workflowService.describeWorkerDeployment({ namespace: client.options.namespace, deploymentName }),
    );
    return description.workerDeploymentInfo?.routingConfig?.currentDeploymentVersion?.buildId;
  }

  async failure(operation: WorkflowHandle) {
    assert(this.client && this.connection);
    const client = this.client;
    const history = await this.connection.withDeadline(Date.now() + 10000, () =>
      client.workflow.getHandle(operation.workflowId).fetchHistory(),
    );
    return history.events?.findLast((event) => event.workflowExecutionFailedEventAttributes)
      ?.workflowExecutionFailedEventAttributes?.failure;
  }

  async close() {
    try {
      const client = this.client;
      if (!client) return;
      for (const operation of this.operations) {
        if ((await this.describe(operation)).status.name === "RUNNING")
          await this.connection?.withDeadline(Date.now() + 10000, () =>
            client.workflow.getHandle(operation.workflowId).terminate("Qualification cleanup"),
          );
      }
    } finally {
      await this.disconnect();
    }
  }

  async disconnect() {
    await this.connection?.close();
    this.connection = undefined;
    this.client = undefined;
  }
}
