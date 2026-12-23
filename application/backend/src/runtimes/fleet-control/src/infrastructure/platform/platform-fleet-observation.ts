import { FleetObservation, WorkerInstancePersistence } from '@pleey/backend-parties/application';
import type { FleetCapacity, WorkerCapacity } from '@pleey/backend-parties/lifecycle';
import { NativeWorkerAccess } from './native-worker-access.js';

export class PlatformFleetObservation extends FleetObservation {
  constructor(
    private readonly access: NativeWorkerAccess,
    private readonly workers: WorkerInstancePersistence,
  ) {
    super();
  }
  async read(installationId: string): Promise<FleetCapacity> {
    const observedAtMs = Date.now();
    const actual = await this.access.platform.list();
    const known = await this.workers.listUnsettled(installationId);
    let complete = true;
    const capacities: WorkerCapacity[] = [];
    for (const worker of known) {
      const target = actual.find((target) => target.reference === worker.platformReference);
      const observation = target ? await this.access.observe(target, installationId).catch(() => null) : null;
      if (target && !observation) complete = false;
      const current = observation?.workerInstanceId === worker.id ? observation : null;
      capacities.push({
        workerInstanceId: worker.id,
        generation: current?.worker?.generation ?? worker.generation,
        ...(current?.statistics ?? {
          parties: 0,
          connections: 0,
          rooms: [],
          maximumParties: 0,
          maximumConnections: 0,
          available: false,
        }),
      });
    }
    return { observedAtMs, complete, workers: capacities };
  }
}
