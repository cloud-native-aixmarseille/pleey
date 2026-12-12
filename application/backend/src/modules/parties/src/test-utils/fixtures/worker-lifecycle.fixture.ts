import type { PartyTransfer } from '../../domain/lifecycle/entities/party-transfer.js';
import type { WorkerDrain, WorkerDrainRequest } from '../../domain/lifecycle/entities/worker-drain.js';
import type {
  FleetCapacity,
  WorkerInstance,
  WorkerSettlement,
} from '../../domain/lifecycle/entities/worker-instance.js';
import { PartyTransferKind, PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../../domain/lifecycle/enums/worker-admission-state.js';
import { WorkerDrainState } from '../../domain/lifecycle/enums/worker-drain-state.js';

export class WorkerLifecycleFixture {
  worker(overrides: Partial<WorkerInstance> = {}): WorkerInstance {
    return {
      id: 'source',
      installationId: 'installation',
      platformReference: 'exact-container',
      processId: 'colyseus-source',
      releaseId: 'release',
      publicAddress: 'games.example.test/source',
      generation: 1,
      admission: WorkerAdmissionState.SERVING,
      drainId: null,
      routeReady: true,
      ...overrides,
    };
  }
  request(overrides: Partial<WorkerDrainRequest> = {}): WorkerDrainRequest {
    return {
      operationId: 'drain',
      installationId: 'installation',
      workerInstanceId: 'source',
      platformReference: 'exact-container',
      expectedGeneration: 1,
      ...overrides,
    };
  }
  drain(overrides: Partial<WorkerDrain> = {}): WorkerDrain {
    return {
      id: 'drain',
      installationId: 'installation',
      workerInstanceId: 'source',
      generation: 1,
      state: WorkerDrainState.DRAINING,
      cancellationRequested: false,
      deferral: null,
      ...overrides,
    };
  }
  capacity(overrides: Partial<FleetCapacity> = {}): FleetCapacity {
    return {
      complete: true,
      observedAtMs: 100,
      workers: [
        {
          workerInstanceId: 'source',
          generation: 1,
          parties: 2,
          connections: 250,
          rooms: [
            { partyId: 'large-party', roomId: 'large-room', connections: 200 },
            { partyId: 'small-party', roomId: 'small-room', connections: 50 },
          ],
          maximumParties: 10,
          maximumConnections: 500,
          available: false,
        },
        {
          workerInstanceId: 'destination',
          generation: 1,
          parties: 1,
          connections: 50,
          rooms: [{ partyId: 'other-party', roomId: 'other-room', connections: 50 }],
          maximumParties: 10,
          maximumConnections: 500,
          available: true,
        },
      ],
      ...overrides,
    };
  }
  pressureCapacity(overrides: Partial<FleetCapacity> = {}): FleetCapacity {
    const [source, destination] = this.capacity().workers;
    return this.capacity({
      workers: [
        {
          ...source,
          available: true,
          connections: 450,
          rooms: [
            { partyId: 'large-party', roomId: 'large-room', connections: 300 },
            { partyId: 'small-party', roomId: 'small-room', connections: 150 },
          ],
        },
        destination,
      ],
      ...overrides,
    });
  }
  settlement(overrides: Partial<WorkerSettlement> = {}): WorkerSettlement {
    return {
      workerInstanceId: 'source',
      operationId: 'drain',
      generation: 1,
      residentRooms: 0,
      pendingSeats: 0,
      pendingMutations: 0,
      ownedParties: 0,
      pendingPublications: 0,
      ...overrides,
    };
  }
  transfer(overrides: Partial<PartyTransfer> = {}): PartyTransfer {
    return {
      id: 'transfer',
      installationId: 'installation',
      partyId: 'party',
      drainId: 'drain',
      kind: PartyTransferKind.HANDOVER,
      state: PartyTransferState.ACTIVE,
      sourceWorkerInstanceId: 'source',
      sourceRoomId: 'old-room',
      destinationWorkerInstanceId: 'destination',
      destinationRoomId: 'new-room',
      destinationWorkerGeneration: 1,
      sourceGeneration: 1,
      destinationGeneration: 2,
      previouslyRunning: true,
      controllers: [
        {
          role: PartyRole.PLAYER,
          participantId: 'participant',
          userId: 'user',
          controllerId: 'old-session',
          controllerGeneration: 4,
          proofHash: 'proof',
        },
      ],
      activatedAtMs: 100,
      resumeAfterMs: 1100,
      sourceSettled: false,
      ...overrides,
    };
  }
}

import { PartyRole } from '@pleey/domain/party';
