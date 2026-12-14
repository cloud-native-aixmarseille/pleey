import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { type BatchObservableCallback, metrics } from '@opentelemetry/api';
import type { PgBoss } from '@pleey/backend-jobs/runtime';
import type { AutoscalingObservationIdentity } from '@pleey/backend-telemetry/configuration';

export interface WorkerPoolIdentity extends AutoscalingObservationIdentity {
  readonly worker_pool: string;
  readonly worker_bindings: string;
}

/** Read the supervisor's persisted observations, never the job table or a cached gauge. */
export class WorkerDemandMetrics implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly meter = metrics.getMeter('pleey-worker');
  private readonly ready = this.meter.createObservableGauge('pleey_worker_ready_jobs');
  private readonly active = this.meter.createObservableGauge('pleey_worker_active_jobs');
  private readonly oldest = this.meter.createObservableGauge('pleey_worker_oldest_ready_seconds');
  private readonly captured = this.meter.createObservableGauge('pleey_worker_captured_at_seconds');
  private readonly expected = this.meter.createObservableGauge('pleey_worker_expected_queues');
  private readonly instruments = [this.ready, this.active, this.oldest, this.captured, this.expected];
  private collecting = false;

  constructor(
    private readonly jobs: Pick<PgBoss, 'getQueueStats'>,
    private readonly queues: readonly string[],
    private readonly identity: WorkerPoolIdentity,
  ) {}

  private readonly observe: BatchObservableCallback = async (result) => {
    if (this.collecting) return;
    this.collecting = true;
    try {
      // One borrowed connection at a time. Avoid stacking reads when PostgreSQL is slow.
      const deadline = performance.now() + 2000;
      const observations = [];
      for (const queue of this.queues) {
        const [snapshot] = await this.jobs.getQueueStats(queue, { limit: 1 });
        if (!snapshot || snapshot.name !== queue || performance.now() > deadline) return;
        const { readyCount, activeCount, readyOldestSeconds } = snapshot;
        const captured = new Date(snapshot.capturedOn).getTime() / 1000;
        if (!Number.isFinite(captured) || ![readyCount, activeCount].every((n) => Number.isSafeInteger(n) && n >= 0))
          return;
        observations.push({ queue, readyCount, activeCount, readyOldestSeconds, captured });
      }
      result.observe(this.expected, this.queues.length, { ...this.identity });
      for (const observation of observations) {
        const labels = { ...this.identity, queue: observation.queue };
        result.observe(this.ready, observation.readyCount, labels);
        result.observe(this.active, observation.activeCount, labels);
        result.observe(this.captured, observation.captured, labels);
        if (observation.readyOldestSeconds !== null)
          result.observe(this.oldest, observation.readyOldestSeconds, labels);
      }
    } catch {
      // An unavailable snapshot is not an empty queue. Let the original observation expire.
    } finally {
      this.collecting = false;
    }
  };

  onApplicationBootstrap() {
    this.meter.addBatchObservableCallback(this.observe, this.instruments);
  }

  onModuleDestroy() {
    this.meter.removeBatchObservableCallback(this.observe, this.instruments);
  }
}
