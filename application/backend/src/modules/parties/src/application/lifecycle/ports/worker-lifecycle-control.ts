import type { WorkerDrainRequest } from '../../../domain/lifecycle/entities/worker-drain.js';
import type { WorkerSettlement } from '../../../domain/lifecycle/entities/worker-instance.js';

export abstract class WorkerLifecycleControl {
  abstract closeAdmission(request: WorkerDrainRequest): Promise<void>;
  abstract reconcileAdmission(request: WorkerDrainRequest): Promise<void>;
  abstract inspectSettlement(request: WorkerDrainRequest): Promise<WorkerSettlement | null>;
}
