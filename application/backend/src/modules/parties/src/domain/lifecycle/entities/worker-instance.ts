import type { WorkerAdmissionState } from '../enums/worker-admission-state.js';

/** An immutable process identity. Platform names and native process IDs are only references. */
export interface WorkerInstanceIdentity {
  readonly id: string;
  readonly installationId: string;
  readonly platformReference: string;
  readonly processId: string;
  readonly releaseId: string;
  readonly publicAddress: string;
}

export interface WorkerInstance extends WorkerInstanceIdentity {
  readonly generation: number;
  readonly admission: WorkerAdmissionState;
  readonly drainId: string | null;
  readonly routeReady: boolean;
}

export interface WorkerRoomDemand {
  readonly partyId: string | null;
  readonly roomId: string;
  readonly connections: number;
}

/** A bounded observation from the actual platform and live process, never inferred from stored liveness. */
export interface WorkerCapacity {
  readonly workerInstanceId: string;
  readonly generation: number;
  readonly parties: number;
  readonly connections: number;
  /** One demand per native room, including its reserved seats. A party cannot be split across workers. */
  readonly rooms: readonly WorkerRoomDemand[];
  readonly maximumParties: number;
  readonly maximumConnections: number;
  readonly available: boolean;
}

export interface FleetCapacity {
  readonly complete: boolean;
  readonly observedAtMs: number;
  readonly workers: readonly WorkerCapacity[];
}

export interface WorkerSettlement {
  readonly workerInstanceId: string;
  readonly operationId: string;
  readonly generation: number;
  readonly residentRooms: number;
  readonly pendingSeats: number;
  readonly pendingMutations: number;
  readonly ownedParties: number;
  readonly pendingPublications: number;
}
