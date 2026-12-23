import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';
import type { WorkerDrain } from '../../../domain/lifecycle/entities/worker-drain.js';
import type { CoordinationStart } from './party-coordination.js';

export enum CoordinationWorkflow {
  DRAIN = 'drainWorker',
  TRANSFER = 'transferParty',
  RECONCILE = 'reconcileParties',
}

export interface CoordinationWorkflowInput {
  readonly operation: CoordinationStart;
  readonly preparationTaskQueue: string;
}

/** Effect contracts. Temporal-specific retry and queue settings belong to its runtime. */
export interface DrainCoordinationActivities {
  reconcileDrain(operation: CoordinationStart): Promise<WorkerDrain>;
  reconcileInstallation(installationId: string): Promise<void>;
  reconcileTransfer(operation: CoordinationStart): Promise<void>;
}

export interface PartyTransferActivities {
  prepareTransfer(operation: CoordinationStart): Promise<Pick<PartyTransfer, 'state'>>;
  advanceTransfer(operation: CoordinationStart): Promise<Pick<PartyTransfer, 'state'>>;
}
