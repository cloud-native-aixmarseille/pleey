import { Injectable } from '@nestjs/common';
import type { WorkerDrainRequest } from '../../../domain/lifecycle/entities/worker-drain.js';
import { WorkerDrainState } from '../../../domain/lifecycle/enums/worker-drain-state.js';
import { FleetObservation } from '../ports/fleet-observation.js';
import { WorkerDrainPersistence } from '../ports/worker-drain-persistence.js';
import { WorkerLifecycleControl } from '../ports/worker-lifecycle-control.js';

@Injectable()
export class ReconcileWorkerDrainUseCase {
  constructor(
    private readonly persistence: WorkerDrainPersistence,
    private readonly inventory: FleetObservation,
    private readonly control: WorkerLifecycleControl,
  ) {}
  async executeOperation(operation: { readonly installationId: string; readonly operationId: string }) {
    return this.execute(await this.persistence.request(operation.installationId, operation.operationId));
  }
  async execute(request: WorkerDrainRequest) {
    const known = await this.persistence.read(request);
    if (known.state === WorkerDrainState.COMPLETED || known.state === WorkerDrainState.CANCELED) return known;
    const settlement = await this.control.inspectSettlement(request);
    const capacity = await this.inventory.read(request.installationId);
    const operation = await this.persistence.reconcile(request, capacity, settlement);
    await this.control.reconcileAdmission(request);
    return operation;
  }
}
