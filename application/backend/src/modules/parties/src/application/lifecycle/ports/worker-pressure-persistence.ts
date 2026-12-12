import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';
import type { FleetCapacity } from '../../../domain/lifecycle/entities/worker-instance.js';

export abstract class WorkerPressurePersistence {
  abstract request(
    installationId: string,
    fleet: FleetCapacity,
    sourceWorkerIds: readonly string[],
  ): Promise<PartyTransfer | null>;
}
