import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import type { PartyTransfer } from '../entities/party-transfer.js';
import type { WorkerCapacity, WorkerInstance, WorkerInstanceIdentity } from '../entities/worker-instance.js';
import { LifecycleRejection } from '../enums/lifecycle-rejection.js';
import { PartyTransferState } from '../enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../enums/worker-admission-state.js';

export class WorkerInstancePolicy {
  requiresReconciliation(worker: WorkerInstance): boolean {
    return worker.admission !== WorkerAdmissionState.RETIRED || worker.routeReady;
  }

  retire(worker: WorkerInstance, generation: number): WorkerInstance {
    if (worker.generation !== generation)
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
    return { ...worker, admission: WorkerAdmissionState.RETIRED, routeReady: false };
  }

  acceptsCapacity(
    capacity: Pick<WorkerCapacity, 'parties' | 'connections' | 'maximumParties' | 'maximumConnections'>,
    requestedConnections: number,
  ): boolean {
    return (
      Number.isSafeInteger(requestedConnections) &&
      requestedConnections >= 0 &&
      this.withinCapacity({
        ...capacity,
        parties: capacity.parties + 1,
        connections: capacity.connections + requestedConnections,
      })
    );
  }

  withinCapacity(
    capacity: Pick<WorkerCapacity, 'parties' | 'connections' | 'maximumParties' | 'maximumConnections'>,
  ): boolean {
    return capacity.parties <= capacity.maximumParties && capacity.connections <= capacity.maximumConnections;
  }

  register(identity: WorkerInstanceIdentity, previous: WorkerInstance | null): WorkerInstance {
    if (previous) {
      for (const key of [
        'id',
        'installationId',
        'platformReference',
        'processId',
        'releaseId',
        'publicAddress',
      ] as const)
        if (previous[key] !== identity[key])
          throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
      return previous;
    }
    return { ...identity, generation: 1, admission: WorkerAdmissionState.STARTING, drainId: null, routeReady: false };
  }

  route(worker: WorkerInstance, generation: number, ready: boolean): WorkerInstance {
    if (worker.generation !== generation)
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
    return {
      ...worker,
      routeReady: ready,
      admission:
        ready && worker.admission === WorkerAdmissionState.STARTING ? WorkerAdmissionState.SERVING : worker.admission,
    };
  }

  acceptsReservation(
    workerInstanceId: string,
    transfer: PartyTransfer | null,
    preparation?: { readonly operationId: string; readonly roomId: string; readonly generation: number },
  ): boolean {
    return Boolean(
      transfer &&
        preparation &&
        transfer.state === PartyTransferState.TRANSFERRED &&
        transfer.id === preparation.operationId &&
        transfer.destinationWorkerInstanceId === workerInstanceId &&
        transfer.destinationRoomId === preparation.roomId &&
        transfer.destinationGeneration === preparation.generation,
    );
  }

  acceptsPlacement(worker: WorkerInstance | null, reserved = false, ownershipRecorded = false): boolean {
    return (
      worker !== null &&
      worker.admission === WorkerAdmissionState.SERVING &&
      worker.routeReady &&
      (!ownershipRecorded || reserved)
    );
  }
}
