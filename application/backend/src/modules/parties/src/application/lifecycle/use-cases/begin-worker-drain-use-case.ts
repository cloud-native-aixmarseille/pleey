import { Injectable } from '@nestjs/common';
import type { WorkerDrainRequest } from '../../../domain/lifecycle/entities/worker-drain.js';
import { WorkerDrainState } from '../../../domain/lifecycle/enums/worker-drain-state.js';
import { FleetObservation } from '../ports/fleet-observation.js';
import { WorkerDrainPersistence } from '../ports/worker-drain-persistence.js';
import { WorkerLifecycleControl } from '../ports/worker-lifecycle-control.js';

@Injectable()
export class BeginWorkerDrainUseCase {
  constructor(
    private readonly persistence: WorkerDrainPersistence,
    private readonly inventory: FleetObservation,
    private readonly control: WorkerLifecycleControl,
  ) {}
  async execute(request: WorkerDrainRequest) {
    const operation = await this.persistence.begin(request, await this.inventory.read(request.installationId));
    if (operation.state === WorkerDrainState.REQUESTED || operation.state === WorkerDrainState.DRAINING)
      await this.control.closeAdmission(request);
    return operation;
  }
}
