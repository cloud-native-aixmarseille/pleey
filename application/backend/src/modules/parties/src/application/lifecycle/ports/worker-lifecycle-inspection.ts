import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';
import type { WorkerDrain } from '../../../domain/lifecycle/entities/worker-drain.js';
import type { WorkerInstance } from '../../../domain/lifecycle/entities/worker-instance.js';

export interface WorkerLifecycleSnapshot {
  readonly worker: WorkerInstance;
  readonly drain: WorkerDrain | null;
  readonly transfers: readonly PartyTransfer[];
}

export abstract class WorkerLifecycleInspection {
  abstract read(installationId: string, workerInstanceId: string): Promise<WorkerLifecycleSnapshot | null>;
}
