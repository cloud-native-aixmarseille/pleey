import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { JobClientMode } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { NativeMetricsFixture } from '@pleey/backend-telemetry/testing';
import { describe, expect, it } from 'vitest';
import { WorkerDemandMetrics } from './worker-demand-metrics.js';

const server = process.env.PLEEY_TEST_DATABASE_URL;

describe('WorkerDemandMetrics', () => {
  it.skipIf(!server)(
    'reports only recorded runnable and active PostgreSQL work, including a real empty queue',
    async ({ onTestFinished }) => {
      // Arrange - pg-boss and the Drizzle driver own the snapshot counts and timestamps.
      const fixture = new NativeDatabaseFixture();
      const database = await fixture.open(server, 'empty');
      onTestFinished(() => fixture.close());
      const setup = createTestJobClient(database, { mode: JobClientMode.MIGRATION, instanceName: 'setup' });
      onTestFinished(() => setup.stop());
      const queue = 'processing';
      await setup.start();
      await setup.createQueue(queue, { retryLimit: 0, deleteAfterSeconds: 3600 });
      await setup.createQueue('empty');
      await setup.send(queue, {});
      const [failed] = await setup.fetch(queue);
      await setup.fail(queue, failed);
      await setup.send(queue, {});
      const [completed] = await setup.fetch(queue);
      await setup.complete(queue, completed);
      await setup.send(queue, {});
      await setup.fetch(queue);
      await setup.send(queue, {});
      await setup.sendAfter(queue, {}, {}, 3600);
      const jobs = createTestJobClient(database, {
        mode: JobClientMode.WORKER,
        instanceName: 'observer',
        persistQueueStats: true,
      });
      onTestFinished(() => jobs.stop());
      const metrics = new NativeMetricsFixture();
      onTestFinished(() => metrics.close());
      const demand = new WorkerDemandMetrics(jobs, [queue, 'empty'], {
        namespace: 'test',
        pod: 'worker-1',
        worker_pool: 'worker',
        worker_bindings: 'example',
      });
      onTestFinished(() => demand.onModuleDestroy());

      // Act
      await jobs.start();
      demand.onApplicationBootstrap();
      await jobs.supervise();
      const points = await metrics.collect();
      const [snapshot] = await jobs.getQueueStats(queue, { limit: 1 });

      // Assert
      expect(snapshot).toMatchObject({ readyCount: 1, activeCount: 1, deferredCount: 1, failedCount: 1 });
      expect(await setup.findJobs(queue, { id: completed.id })).toMatchObject([{ state: 'completed' }]);
      expect(points).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'pleey_worker_expected_queues', value: 2 }),
          expect.objectContaining({
            name: 'pleey_worker_captured_at_seconds',
            value: new Date(snapshot.capturedOn).getTime() / 1000,
          }),
          expect.objectContaining({
            name: 'pleey_worker_ready_jobs',
            value: 1,
            attributes: expect.objectContaining({ queue }),
          }),
          expect.objectContaining({
            name: 'pleey_worker_active_jobs',
            value: 1,
            attributes: expect.objectContaining({ queue }),
          }),
          expect.objectContaining({
            name: 'pleey_worker_ready_jobs',
            value: 0,
            attributes: expect.objectContaining({ queue: 'empty' }),
          }),
        ]),
      );
    },
    20000,
  );
});
