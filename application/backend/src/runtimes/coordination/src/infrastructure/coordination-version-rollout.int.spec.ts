import assert from 'node:assert/strict';
import { CoordinationWorkflow } from '@pleey/backend-parties/lifecycle';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { NativeCoordinationFixture } from '../test-utils/fixtures/integration/native-coordination-fixture.js';

const address = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;
describe.skipIf(!address)('Coordination version rollout', () => {
  it('pins unfinished operations through promotion and rollback while routing new operations to the current build', async () => {
    // Arrange: real production workflow bundles and workers; controlled activity completion keeps both versions in use.
    assert(address);
    const previous = new NativeCoordinationFixture();
    const next = new NativeCoordinationFixture(undefined, {
      deploymentName: previous.deployment,
      buildId: 'release-two',
    });
    onTestFinished(async () => {
      previous.releaseReconciliation();
      next.releaseReconciliation();
      try {
        if (previous.client) await previous.terminateOwnedWorkflows();
      } finally {
        await Promise.all([previous.close(), next.close()]);
      }
    });
    previous.blockReconciliation();
    next.blockReconciliation();
    await previous.open(address);
    await vi.waitFor(() => previous.activateVersion(), { timeout: 20000, interval: 200 });
    const first = previous.operation();
    const second = previous.operation();
    const options = {
      taskQueue: previous.configuration.connection.taskQueue,
      workflowExecutionTimeout: 45000,
    };
    const oldHandle = await previous.client.workflow.start(CoordinationWorkflow.TRANSFER, {
      ...options,
      workflowId: `native-qualification-${first.operationId}`,
      args: [{ operation: first, preparationTaskQueue: previous.configuration.connection.preparationTaskQueue }],
    });
    await expect.poll(() => previous.reconciled, { timeout: 10000 }).toContainEqual(first);

    // Act: promotion and rollback affect future operations, not the version of either unfinished execution.
    await next.open(address);
    await vi.waitFor(() => next.activateVersion(), { timeout: 20000, interval: 200 });
    const newHandle = await next.client.workflow.start(CoordinationWorkflow.TRANSFER, {
      ...options,
      workflowId: `native-qualification-${second.operationId}`,
      args: [{ operation: second, preparationTaskQueue: next.configuration.connection.preparationTaskQueue }],
    });
    await expect.poll(() => next.reconciled, { timeout: 10000 }).toContainEqual(second);
    await previous.activateVersion();
    previous.releaseReconciliation();
    await oldHandle.result();

    // Assert: only the old pinned operation completed. The newer one still requires its retained executable.
    expect((await newHandle.describe()).status.name).toBe('RUNNING');
    const afterRollback = previous.operation();
    const rollbackHandle = await previous.client.workflow.start(CoordinationWorkflow.TRANSFER, {
      ...options,
      workflowId: `native-qualification-${afterRollback.operationId}`,
      args: [
        { operation: afterRollback, preparationTaskQueue: previous.configuration.connection.preparationTaskQueue },
      ],
    });
    await rollbackHandle.result();
    expect(previous.reconciled).toContainEqual(afterRollback);
    expect(previous.reconciled).not.toContainEqual(second);
    expect(next.reconciled).not.toContainEqual(first);
    next.releaseReconciliation();
    await newHandle.result();
  }, 60000);
});
