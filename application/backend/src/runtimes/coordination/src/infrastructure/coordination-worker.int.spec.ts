import assert from 'node:assert/strict';
import { CoordinationWorkflow } from '@pleey/backend-parties/lifecycle';
import { NativeMetricsFixture } from '@pleey/backend-telemetry/testing';
import { NativeConnection } from '@temporalio/worker';
import { describe, expect, it, vi } from 'vitest';
import { NativeCoordinationFixture } from '../test-utils/fixtures/integration/native-coordination-fixture.js';

describe('CoordinationWorker', () => {
  it.skipIf(!process.env.PLEEY_TEST_TEMPORAL_ADDRESS)(
    'runs the published pinned workflow and retries effects on its separate preparation queue',
    async () => {
      // Arrange: native server/worker/version routing cannot be established by a mocked workflow client.
      const metrics = new NativeMetricsFixture();
      const fixture = new NativeCoordinationFixture({ namespace: 'qualification', pod: 'coordination-one' });
      try {
        const address = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;
        assert(address);
        await fixture.open(address);
        await vi.waitFor(() => fixture.activateVersion(), { timeout: 20000, interval: 200 });
        const operation = fixture.operation();
        fixture.blockReconciliation();

        // Act
        const handle = await fixture.client.workflow.start(CoordinationWorkflow.TRANSFER, {
          workflowId: `native-qualification-${operation.operationId}`,
          taskQueue: fixture.configuration.connection.taskQueue,
          args: [{ operation, preparationTaskQueue: fixture.configuration.connection.preparationTaskQueue }],
          workflowExecutionTimeout: '20s',
        });
        await vi.waitFor(
          async () => {
            const current = await metrics.collect();
            expect(
              current.some((point) => point.name === 'pleey_coordination_occupied_slots' && point.value === 1),
            ).toBe(true);
          },
          { timeout: 10000, interval: 100 },
        );
        fixture.releaseReconciliation();
        await handle.result();

        // Assert
        expect(fixture.coordinator.isReady).toBe(true);
        expect(fixture.received).toEqual([operation, operation]);
        const description = await handle.describe();
        expect(description.status.name).toBe('COMPLETED');
        const observations = await metrics.collect();
        const timestamps = observations.filter((point) => point.name === 'pleey_coordination_observed_at_seconds');
        expect(timestamps).toHaveLength(2);
        expect(timestamps.map((point) => point.attributes)).toEqual(
          expect.arrayContaining(
            ['workflow', 'activity'].map((kind) => ({
              namespace: 'qualification',
              pod: 'coordination-one',
              task_type: kind,
              temporal_namespace: fixture.configuration.connection.namespace,
              temporal_worker_deployment_name: fixture.deployment,
              temporal_worker_build_id: fixture.buildId,
            })),
          ),
        );
        expect(
          observations.filter((point) => point.name === 'pleey_coordination_slot_capacity').map((point) => point.value),
        ).toEqual([2, 2]);
        const unavailable = vi
          .spyOn(NativeConnection.prototype, 'withDeadline')
          .mockRejectedValue(new Error('TEMPORAL_UNAVAILABLE'));
        try {
          const missing = await metrics.collect();
          const retained = missing.filter((point) => point.name === 'pleey_coordination_observed_at_seconds');
          // Native SDKs may omit or retain the last gauge. Neither can refresh its source age.
          expect(retained.every((point) => timestamps.some((previous) => previous.value === point.value))).toBe(true);
        } finally {
          unavailable.mockRestore();
        }
      } finally {
        try {
          await fixture.close();
        } finally {
          await metrics.close();
        }
      }
    },
    45000,
  );
});
