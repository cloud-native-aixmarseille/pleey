import type { partyTransfers, workerDrains, workerInstances } from '@pleey/backend-database/schema';
import type { PartyTransfer, TransferController } from '../../domain/lifecycle/entities/party-transfer.js';
import type { WorkerDrain } from '../../domain/lifecycle/entities/worker-drain.js';
import type { WorkerInstance } from '../../domain/lifecycle/entities/worker-instance.js';
import type { PartyTransferKind, PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import type { WorkerAdmissionState } from '../../domain/lifecycle/enums/worker-admission-state.js';
import type { WorkerDrainDeferral, WorkerDrainState } from '../../domain/lifecycle/enums/worker-drain-state.js';

/** Database check constraints own representation validation; these mappings introduce no transitions. */
export class LifecycleRecordMapper {
  worker(row: typeof workerInstances.$inferSelect): WorkerInstance {
    return {
      id: row.id,
      installationId: row.installationId,
      platformReference: row.platformReference,
      processId: row.processId,
      releaseId: row.releaseId,
      publicAddress: row.publicAddress,
      generation: row.generation,
      admission: row.admission as WorkerAdmissionState,
      drainId: row.drainId,
      routeReady: row.routeReady,
    };
  }
  drain(row: typeof workerDrains.$inferSelect): WorkerDrain {
    return {
      id: row.id,
      installationId: row.installationId,
      workerInstanceId: row.workerInstanceId,
      generation: row.generation,
      state: row.state as WorkerDrainState,
      cancellationRequested: row.cancellationRequested,
      deferral: row.deferral as WorkerDrainDeferral | null,
    };
  }
  transfer(row: typeof partyTransfers.$inferSelect): PartyTransfer {
    return {
      id: row.id,
      installationId: row.installationId,
      partyId: row.partyId,
      drainId: row.drainId,
      sourceWorkerInstanceId: row.sourceWorkerInstanceId,
      sourceRoomId: row.sourceRoomId,
      destinationWorkerInstanceId: row.destinationWorkerInstanceId,
      destinationRoomId: row.destinationRoomId,
      destinationWorkerGeneration: row.destinationWorkerGeneration,
      sourceGeneration: row.sourceGeneration,
      destinationGeneration: row.destinationGeneration,
      previouslyRunning: row.previouslyRunning,
      sourceSettled: row.sourceSettled,
      kind: row.kind as PartyTransferKind,
      state: row.state as PartyTransferState,
      controllers: row.controllers as readonly TransferController[],
      activatedAtMs: row.activatedAt?.getTime() ?? null,
      resumeAfterMs: row.resumeAfter?.getTime() ?? null,
    };
  }
}
