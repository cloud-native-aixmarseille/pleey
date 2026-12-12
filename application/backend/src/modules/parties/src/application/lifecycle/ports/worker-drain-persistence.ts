import type { WorkerDrain, WorkerDrainRequest } from '../../../domain/lifecycle/entities/worker-drain.js';
import type { FleetCapacity, WorkerSettlement } from '../../../domain/lifecycle/entities/worker-instance.js';

export abstract class WorkerDrainPersistence {
  abstract request(installationId: string, operationId: string): Promise<WorkerDrainRequest>;
  abstract read(request: WorkerDrainRequest): Promise<WorkerDrain>;
  abstract begin(request: WorkerDrainRequest, capacity: FleetCapacity): Promise<WorkerDrain>;
  abstract cancel(request: WorkerDrainRequest): Promise<WorkerDrain>;
  abstract reconcile(
    request: WorkerDrainRequest,
    capacity: FleetCapacity,
    settlement: WorkerSettlement | null,
  ): Promise<WorkerDrain>;
}
