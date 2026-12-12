import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { type BatchObservableCallback, metrics } from '@opentelemetry/api';
import type { DistributedRealtime } from './distributed-realtime.js';

/** Native room/seat observations only; HPA and its metrics adapter own desired counts. */
export class RealtimeCapacityMetrics implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly meter = metrics.getMeter('pleey-realtime');
  private readonly rooms = this.meter.createObservableGauge('pleey_realtime_room_occupancy');
  private readonly connections = this.meter.createObservableGauge('pleey_realtime_connection_occupancy');
  private readonly observedAt = this.meter.createObservableGauge('pleey_realtime_observed_at_seconds');
  private readonly instruments = [this.rooms, this.connections, this.observedAt];
  constructor(private readonly distributed: DistributedRealtime) {}

  private readonly observe: BatchObservableCallback = async (result) => {
    const identity = this.distributed.configuration.autoscalingIdentity;
    if (!identity || !this.distributed.isReady) return;
    try {
      const capacity = await this.distributed.inspectCapacity();
      result.observe(this.rooms, capacity.parties / capacity.maximumParties, { ...identity });
      result.observe(this.connections, capacity.connections / capacity.maximumConnections, { ...identity });
      result.observe(this.observedAt, Date.now() / 1000, { ...identity });
    } catch {
      // The last source time must age out. A collector scrape cannot make old capacity fresh.
    }
  };
  onApplicationBootstrap() {
    if (this.distributed.configuration.autoscalingIdentity)
      this.meter.addBatchObservableCallback(this.observe, this.instruments);
  }
  onModuleDestroy() {
    this.meter.removeBatchObservableCallback(this.observe, this.instruments);
  }
}
