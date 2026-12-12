import type { WorkerDrainAction, WorkerDrainDeferral, WorkerDrainState } from '../enums/worker-drain-state.js';

export interface WorkerDrainDecision {
  readonly action: WorkerDrainAction;
  readonly deferral: WorkerDrainDeferral | null;
}

export interface WorkerDrainPartyFacts {
  readonly partyId: string;
  readonly generation: number;
  readonly ended: boolean;
}

export interface WorkerDrain {
  readonly id: string;
  readonly installationId: string;
  readonly workerInstanceId: string;
  readonly generation: number;
  readonly state: WorkerDrainState;
  readonly cancellationRequested: boolean;
  readonly deferral: WorkerDrainDeferral | null;
}

export interface WorkerDrainRequest {
  readonly operationId: string;
  readonly installationId: string;
  readonly workerInstanceId: string;
  readonly platformReference: string;
  readonly expectedGeneration: number;
}
