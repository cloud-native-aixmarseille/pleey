import type { FleetCapacity } from '../../../domain/lifecycle/entities/worker-instance.js';

export abstract class FleetObservation {
  abstract read(installationId: string): Promise<FleetCapacity>;
}
